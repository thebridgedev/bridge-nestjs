import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Actor } from '@nebulr-group/bridge-auth-core/server';
import { AcceptAuth, BridgeAuthGuard, CurrentActor, Public, RequireFlag } from '../src';
import { BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleOptions } from '../src/options';
import { BACKEND_CREDENTIALS, CREDENTIAL_HEADERS } from './conformance/backend-credentials';
import { bridgeFor } from './conformance/bridge-stand-in';

/**
 * TBP-412: bridge-nestjs 1.0 meets every line of the backend credentials reference. The rows are data
 * (conformance/backend-credentials.ts) so each backend port runs the same ones. Bridge is a stand-in here: what it
 * answers for each credential is the row's; what the guard does with the answer is what is tested.
 */

@Controller()
class Routes {
  @RequireFlag('reports')
  @Get('gated')
  gated(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }

  @RequireFlag('reports')
  @Post('gated')
  gatedWrite(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }

  @Get('ungated')
  ungated(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }

  @Public()
  @Get('open')
  open(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }

  @AcceptAuth('jwt')
  @RequireFlag('reports')
  @Get('people-only')
  peopleOnly(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }

  @AcceptAuth('api_token')
  @RequireFlag('reports')
  @Get('keys-only')
  keysOnly(@CurrentActor() actor: Actor | null) {
    return { caller: actor?.kind ?? null };
  }
}

describe('backend credentials reference (TBP-412): bridge-nestjs 1.0', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it.each(BACKEND_CREDENTIALS.map((row) => [row.line, row] as const))('%s', async (_line, row) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [Routes],
      providers: [
        BridgeAuthGuard,
        { provide: BRIDGE_OPTIONS, useValue: {} as BridgeModuleOptions },
        { provide: BRIDGE_SERVER, useValue: bridgeFor(row) },
        { provide: APP_GUARD, useExisting: BridgeAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    let call = (row.method ?? 'GET') === 'POST' ? request(app.getHttpServer()).post(`/${row.route}`) : request(app.getHttpServer()).get(`/${row.route}`);
    for (const [name, value] of Object.entries(CREDENTIAL_HEADERS[row.credential])) call = call.set(name, value);
    const answer = await call;
    expect({ status: answer.status, code: answer.body?.code }).toEqual({ status: row.status, code: row.code ?? answer.body?.code });
    if (row.message !== undefined) expect(String(answer.body?.message)).toContain(row.message);
    if (row.caller !== undefined) expect(answer.body?.caller).toBe(row.caller);
    if (row.type !== undefined) expect(answer.body?.type).toBe(row.type);
    if (row.flag !== undefined) expect(answer.body?.flag).toBe(row.flag);
    for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(answer.headers[name])).toContain(part);
  });
});
