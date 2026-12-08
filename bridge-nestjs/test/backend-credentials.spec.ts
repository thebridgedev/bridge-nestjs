import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BridgeError, FlagSet, type Actor, type BridgeServer, type RequestLike } from '@nebulr-group/bridge-auth-core/server';
import { AcceptAuth, BridgeAuthGuard, CurrentActor, Public, RequireFlag } from '../src';
import { BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleOptions } from '../src/options';
import { BACKEND_CREDENTIALS, CREDENTIAL_HEADERS, type Row } from './conformance/backend-credentials';

/**
 * TBP-412: bridge-nestjs 1.0 meets every line of the backend credentials reference. The rows are data
 * (conformance/backend-credentials.ts) so each backend port runs the same ones. Bridge is a stand-in here: what it
 * answers for each credential is the row's; what the guard does with the answer is what is tested.
 */

const person: Actor = { kind: 'person', id: 'usr-1', personId: 'usr-1', workspaceId: 'ws-1', sessionId: 's-1', appId: 'app-1', standing: 'active' };
const appKey = { kind: 'app_key', id: 'app-key-1', workspaceId: null, appId: 'app-1', standing: 'active' } as unknown as Actor;
const workspaceKey = { kind: 'service_account_key', id: 'ws-key-1', workspaceId: 'ws-1', appId: 'app-1', standing: 'active' } as unknown as Actor;
const job = { kind: 'job', id: 'job-1', personId: null, workspaceId: 'ws-1', sessionId: null, appId: 'app-1', standing: 'active' } as unknown as Actor;

const problem = (status: number, type: string, extra: Record<string, unknown> = {}) => ({ type: `urn:bridge:problem:${type}`, title: type, status, detail: type, ...extra });
const locked = new BridgeError('plan-required', 'Locked for payment.', { status: 402, code: 'billing-locked', problem: problem(402, 'billing-locked', { reason: 'billing_locked', billing: { access: 'payment_due' } }) });
const notActive = new BridgeError('forbidden', 'Suspended.', { status: 403, code: 'workspace-not-active', problem: problem(403, 'workspace-not-active', { standing: 'suspended' }) });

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

/** Bridge, standing in: answers each credential as the row says. */
function bridgeFor(row: Row): BridgeServer {
  // Off by the plan: Bridge names the plan feature the flag's rule needs.
  const off = row.offBy === 'plan' ? { metadata: { entitlement: 'reports' } } : {};
  const flagSet = (on = row.flagOn ?? true) => new FlagSet(new Map([['reports', { key: 'reports', value: on, reason: 'TARGETING_MATCH', ...(on ? {} : off) }]]));
  return {
    check: async (checked: RequestLike & { method?: string }) => {
      const headers = checked.headers as Record<string, string | undefined>;
      const bearer = headers['authorization'];
      const key = headers['x-api-key'];
      const write = (checked.method ?? 'GET') !== 'GET';
      if (bearer === 'Bearer person-token') {
        if (write && row.workspace === 'locked') return { ok: false, error: locked };
        if (write && row.workspace === 'suspended') return { ok: false, error: notActive };
        return { ok: true, actor: person };
      }
      if (bearer === 'Bearer job-token') return { ok: true, actor: job };
      if (bearer === 'Bearer expired-token') return { ok: false, error: new BridgeError('signed-out', 'Expired.', { status: 401, code: 'expired' }) };
      // What auth-core answers once its 10 second limit on a call to Bridge runs out (test/bridge-silent.spec.ts shows it for real).
      if (bearer === 'Bearer silent-token') return { ok: false, error: new BridgeError('unavailable', 'No answer.', { status: 503, code: 'workspace-state-unavailable', problem: problem(503, 'unavailable') }) };
      if (bearer === 'Bearer revoked-token' || key === 'revoked-key') return { ok: false, error: new BridgeError('signed-out', 'Revoked.', { status: 401, code: 'revoked' }) };
      if (bearer === 'Bearer any-token' || key === 'any-key') return { ok: false, error: new BridgeError('unavailable', 'Behind.', { status: 503, code: 'unavailable' }) };
      if (key === 'app-key') return { ok: true, actor: appKey };
      if (key === 'workspace-key') return { ok: true, actor: workspaceKey };
      // auth-core's verifier: a key the issuer does not know as this app's is not active.
      return { ok: false, error: new BridgeError('signed-out', 'No.', { status: 401, code: 'inactive' }) };
    },
    flags: {
      // A workspace key's results are for the workspace it names: the flag is on for it only when asked for ws-1.
      forRequest: async (asked: RequestLike, _hints: unknown, options: { workspace?: string } = {}) =>
        (asked.headers as Record<string, string | undefined>)['x-api-key'] === 'workspace-key' && options.workspace !== 'ws-1' ? flagSet(false) : flagSet(),
      forVisitor: async () => new FlagSet(),
    },
  } as unknown as BridgeServer;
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
