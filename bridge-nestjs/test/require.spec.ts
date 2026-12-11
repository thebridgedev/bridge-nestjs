import { Controller, Get, INestApplication, Post, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { RequestLike } from '@nebulr-group/bridge-auth-core/server';
import { AcceptAuth, BridgeAuthGuard, BridgeService, CurrentActor, RequireFlag, type RequireOptions } from '../src';
import { BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleOptions } from '../src/options';
import { APP_GUARD } from '@nestjs/core';
import { BACKEND_CREDENTIALS, CREDENTIAL_HEADERS, type Route, type Row } from './conformance/backend-credentials';
import { bridgeFor } from './conformance/bridge-stand-in';

/**
 * Naming table D3: `require` is the one server sign-in check. `BridgeService.require(request, options)` decides exactly
 * as `BridgeAuthGuard` does, so it runs the same backend credentials rows (TBP-412), with no guard at all: each route
 * kind is an options object, the same keys as a route rule.
 */
const OPTIONS: Record<Route, RequireOptions> = {
  gated: { featureFlag: 'reports' },
  ungated: {},
  open: { public: true },
  'people-only': { accept: 'jwt', featureFlag: 'reports' },
  'keys-only': { accept: 'api_token', featureFlag: 'reports' },
};

@Controller()
class Routes {
  constructor(private readonly bridge: BridgeService) {}

  @Get(':route')
  async read(@Req() req: RequestLike & { params: { route: Route } }) {
    const caller = await this.bridge.require(req, OPTIONS[req.params.route]);
    return { caller: caller?.kind ?? null };
  }

  @Post(':route')
  async write(@Req() req: RequestLike & { params: { route: Route } }) {
    const caller = await this.bridge.require(req, OPTIONS[req.params.route]);
    return { caller: caller?.kind ?? null };
  }
}

async function appFor(row: Row, controllers: unknown[] = [Routes], guard = false): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: controllers as never[],
    providers: [
      BridgeService,
      { provide: BRIDGE_OPTIONS, useValue: {} as BridgeModuleOptions },
      { provide: BRIDGE_SERVER, useValue: bridgeFor(row) },
      ...(guard ? [BridgeAuthGuard, { provide: APP_GUARD, useExisting: BridgeAuthGuard }] : []),
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

async function call(app: INestApplication, row: Row, path: string = `/${row.route}`) {
  let pending = (row.method ?? 'GET') === 'POST' ? request(app.getHttpServer()).post(path) : request(app.getHttpServer()).get(path);
  for (const [name, value] of Object.entries(CREDENTIAL_HEADERS[row.credential])) pending = pending.set(name, value);
  return pending;
}

describe('BridgeService.require (D3): the backend credentials reference (TBP-412), without the guard', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it.each(BACKEND_CREDENTIALS.map((row) => [row.line, row] as const))('%s', async (_line, row) => {
    app = await appFor(row);
    const answer = await call(app, row);
    expect({ status: answer.status, code: answer.body?.code }).toEqual({ status: row.status, code: row.code ?? answer.body?.code });
    if (row.message !== undefined) expect(String(answer.body?.message)).toContain(row.message);
    if (row.caller !== undefined) expect(answer.body?.caller).toBe(row.caller);
    if (row.type !== undefined) expect(answer.body?.type).toBe(row.type);
    if (row.flag !== undefined) expect(answer.body?.flag).toBe(row.flag);
    for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(answer.headers[name])).toContain(part);
  });
});

@Controller()
class Decorated {
  constructor(private readonly bridge: BridgeService) {}

  @AcceptAuth('any')
  @RequireFlag('reports')
  @Get('any')
  any(@CurrentActor() actor: { kind: string } | null) {
    return { caller: actor?.kind ?? null };
  }

  @AcceptAuth('both')
  @RequireFlag('reports')
  @Get('both')
  both(@CurrentActor() actor: { kind: string } | null) {
    return { caller: actor?.kind ?? null };
  }

  @Get('inside/:flag')
  async inside(@Req() req: RequestLike & { params: { flag: string } }, @CurrentActor() actor: { kind: string } | null) {
    // The guard already let the person in; require inside the handler gates on a second flag.
    const caller = await this.bridge.require(req, { featureFlag: req.params.flag });
    return { caller: caller.kind, guard: actor?.kind ?? null };
  }
}

describe('accept values (D3)', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  const row = (credential: Row['credential']): Row => ({ line: '', credential, route: 'gated', status: 200 });

  it.each(['any', 'both'])("@AcceptAuth('%s') takes either, and the token decides when both come", async (accept) => {
    app = await appFor(row('person-and-key'), [Decorated], true);
    expect((await call(app, row('person-and-key'), `/${accept}`)).body).toEqual({ caller: 'person' });
    expect((await call(app, row('app-key'), `/${accept}`)).body).toEqual({ caller: 'app_key' });
  });

  it('require inside a guarded handler: refuses a second flag that is off, with the feature-refusal body', async () => {
    app = await appFor(row('person'), [Decorated], true);
    expect((await call(app, row('person'), '/inside/reports')).body).toEqual({ caller: 'person', guard: 'person' });
    const refused = await call(app, row('person'), '/inside/exports');
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'FEATURE_OFF', flag: 'exports' });
  });
});
