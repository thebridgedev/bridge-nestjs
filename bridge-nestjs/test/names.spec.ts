import { Logger, type INestApplication } from '@nestjs/common';
import type { BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import request from 'supertest';
import { BridgeQuotaService, BridgeService, type RouteRule } from '../src';
import { forgetDeprecations } from '../src/deprecated';
import { createSignedIssuer, type SignedIssuer } from './support/signed-issuer';
import { startApp } from './support/test-app';

// The naming table's decisions (TBP-840, owner 7 Dec 2026): D1 route rules use bridge-svelte's keys (`match`, `public`),
// D2 the server's flag reads are named as auth-core's (`flags.forRequest / forVisitor / forWorkspace`), D5 "workspace",
// never "tenant". Every old name still works the same and says once that it is deprecated.

let warnings: string[] = [];
let spy: jest.SpyInstance;
beforeEach(() => {
  forgetDeprecations();
  warnings = [];
  spy = jest.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
    warnings.push(String(message));
  });
});
afterEach(() => spy.mockRestore());

describe('BridgeService.flags: named as auth-core reads them (D2)', () => {
  const calls: unknown[][] = [];
  const flagSet = { enabled: () => true };
  const server = {
    flags: {
      forRequest: async (...args: unknown[]) => { calls.push(['forRequest', ...args]); return flagSet; },
      forVisitor: async (...args: unknown[]) => { calls.push(['forVisitor', ...args]); return flagSet; },
      forWorkspace: async (...args: unknown[]) => { calls.push(['forWorkspace', ...args]); return flagSet; },
    },
    close: async () => undefined,
  } as unknown as BridgeServer;
  const service = new BridgeService(server);
  const req = { headers: { authorization: 'Bearer t' } };
  beforeEach(() => { calls.length = 0; });

  it('reads for a request, a visitor and a workspace, with no warning', async () => {
    await service.flags.forRequest(req, { a: 1 });
    await service.flags.forVisitor({ country: 'SE' });
    await service.flags.forWorkspace('w1');
    expect(calls).toEqual([['forRequest', req, { a: 1 }, {}], ['forVisitor', { country: 'SE' }], ['forWorkspace', 'w1', {}]]);
    expect(warnings).toEqual([]);
  });

  it('flags(request) and visitorFlags() still read the same, and each says once that it is deprecated', async () => {
    await service.flags(req);
    await service.flags(req, { a: 1 });
    await service.visitorFlags({ country: 'SE' });
    await service.visitorFlags();
    expect(calls).toEqual([['forRequest', req, {}, {}], ['forRequest', req, { a: 1 }, {}], ['forVisitor', { country: 'SE' }], ['forVisitor', {}]]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/BridgeService\.flags\(request\) is deprecated.*flags\.forRequest\(request\)/);
    expect(warnings[1]).toMatch(/BridgeService\.visitorFlags\(\) is deprecated.*flags\.forVisitor\(\)/);
  });
});

describe('BridgeQuotaService.workspaceIdFor: "workspace", never "tenant" (D5)', () => {
  it('tenantIdFor still gives the same id and says once that it is deprecated', () => {
    const bridge = { actorOf: () => ({ workspaceId: 'ws-1' }) } as unknown as BridgeService;
    const quota = new BridgeQuotaService(bridge, {} as never, {} as never);
    expect(quota.workspaceIdFor({})).toBe('ws-1');
    expect(warnings).toEqual([]);
    expect(quota.tenantIdFor({})).toBe('ws-1');
    expect(quota.tenantIdFor({})).toBe('ws-1');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/tenantIdFor\(\) is deprecated.*workspaceIdFor\(\)/);
  });
});

describe('route rules: bridge-svelte keys (D1)', () => {
  let issuer: SignedIssuer;
  let app: INestApplication | undefined;
  beforeEach(async () => {
    issuer = await createSignedIssuer();
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  const get = (path: string) => request(app!.getHttpServer()).get(path);
  const withRules = async (rules: RouteRule[], defaultAccess?: 'public' | 'protected') => {
    app = await startApp(issuer, { guard: { global: true, rules, ...(defaultAccess ? { defaultAccess } : {}) } });
  };

  it('`match` with `public: true` opens a route; `match` without `public` needs a credential, even under defaultAccess public', async () => {
    await withRules([{ match: '/open/**', public: true }, { match: '/beta' }], 'public');
    expect((await get('/open/a/b')).status).toBe(200);
    expect((await get('/beta')).status).toBe(401);
    expect(warnings).toEqual([]);
  });

  it('`public: false` is the same as leaving it out', async () => {
    await withRules([{ match: '/open/**', public: false }]);
    expect((await get('/open/a/b')).status).toBe(401);
  });

  it('the old `path` and `privilege` still work the same, and each says once that it is deprecated', async () => {
    await withRules([{ path: '/open/**', privilege: 'ANONYMOUS' }, { path: '/beta', privilege: 'AUTHENTICATED' }, { path: '/items/*', privilege: 'AUTHENTICATED' }], 'public');
    expect((await get('/open/a/b')).status).toBe(200);
    expect((await get('/beta')).status).toBe(401);
    expect(warnings.filter((each) => /route rule's `path` is deprecated/.test(each))).toHaveLength(1);
    expect(warnings.filter((each) => /route rule's `privilege` is deprecated/.test(each))).toHaveLength(1);
  });

  it('a rule whose old and new names disagree is refused at start', async () => {
    await expect(withRules([{ match: '/a', path: '/b' }])).rejects.toThrow(/`path` is the old name of `match`/);
    await expect(withRules([{ match: '/a', public: true, privilege: 'AUTHENTICATED' }])).rejects.toThrow(/disagree/);
    await expect(withRules([{ match: '/a', public: false, privilege: 'ANONYMOUS' }])).rejects.toThrow(/disagree/);
  });

  it('old and new names that agree are taken', async () => {
    await withRules([{ match: '/open/**', path: '/open/**', public: true, privilege: 'ANONYMOUS' }]);
    expect((await get('/open/a/b')).status).toBe(200);
  });
});
