import type { BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { BridgeService } from '../src';

/**
 * TBP-339: code with no request (a scheduled job) reads one workspace's flags and limit through BridgeService. The
 * service passes the call to auth-core's server as it is; caching, the app key and failing closed live there.
 */
describe('BridgeService: one workspace, with no request', () => {
  const flagSet = { enabled: (key: string) => key === 'export-csv' };
  const snapshot = { metric: 'seats', used: 3, limit: 5 };
  const calls: unknown[][] = [];
  const server = {
    flags: { forWorkspace: async (...args: unknown[]) => { calls.push(['forWorkspace', ...args]); return flagSet; } },
    usage: { quota: async (...args: unknown[]) => { calls.push(['quota', ...args]); return snapshot; } },
    close: async () => undefined,
  } as unknown as BridgeServer;
  const service = new BridgeService(server);

  beforeEach(() => { calls.length = 0; });

  it('reads a workspace\'s flags with the hints given, and no hints by default', async () => {
    expect((await service.flags.forWorkspace('w1', { region: 'eu' })).enabled('export-csv')).toBe(true);
    await service.flags.forWorkspace('w2');
    expect(calls).toEqual([['forWorkspace', 'w1', { region: 'eu' }], ['forWorkspace', 'w2', {}]]);
  });

  it('reads a workspace\'s quota with no actor', async () => {
    expect(await service.quota('seats', { workspace: 'w1' })).toEqual(snapshot);
    expect(calls).toEqual([['quota', 'seats', { workspace: 'w1' }]]);
  });

  it('lets a refusal or an outage from auth-core through as it came', async () => {
    const refused = Object.assign(new Error('forbidden'), { status: 403 });
    const failing = new BridgeService({ ...server, flags: { forWorkspace: async () => { throw refused; } }, usage: { quota: async () => { throw refused; } } } as unknown as BridgeServer);
    await expect(failing.flags.forWorkspace('other-app')).rejects.toBe(refused);
    await expect(failing.quota('seats', { workspace: 'other-app' })).rejects.toBe(refused);
  });
});

describe('BridgeModule: one workspace, with no request, through the module', () => {
  // Imported here so the pass-through tests above need no issuer.
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { createSignedIssuer } = require('./support/signed-issuer') as typeof import('./support/signed-issuer');
  const { startApp } = require('./support/test-app') as typeof import('./support/test-app');

  async function appWith(overrides: Record<string, unknown> = {}) {
    const issuer = await createSignedIssuer();
    const keyReads: { key: string | null; workspace: string | null }[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.method === 'POST' && new URL(request.url).pathname === '/v2/flags/ofrep/v1/evaluate/flags' && request.headers.get('x-api-key') !== null) {
        const workspace = request.headers.get('bridge-workspace');
        keyReads.push({ key: request.headers.get('x-api-key'), workspace });
        return Response.json({ flags: [{ key: 'export-csv', value: workspace === 'w1', reason: 'TARGETING_MATCH' }] });
      }
      return issuer.fetch(request);
    }) as typeof fetch;
    const app = await startApp(issuer, { fetch: fetchFn, ...overrides });
    return { app, keyReads };
  }

  it('reads with the app key and Bridge-Workspace, and keeps the answer per workspace', async () => {
    const { app, keyReads } = await appWith();
    const bridge = app.get(BridgeService);
    expect((await bridge.flags.forWorkspace('w1')).enabled('export-csv')).toBe(true);
    expect((await bridge.flags.forWorkspace('w1')).enabled('export-csv')).toBe(true);
    expect((await bridge.flags.forWorkspace('w2')).enabled('export-csv')).toBe(false);
    expect(keyReads).toEqual([{ key: 'app-key-for-tests', workspace: 'w1' }, { key: 'app-key-for-tests', workspace: 'w2' }]);
    await app.close();
  });

  it('passes workspaceReadsTtlMs on: 0 asks every time', async () => {
    const { app, keyReads } = await appWith({ workspaceReadsTtlMs: 0 });
    const bridge = app.get(BridgeService);
    await bridge.flags.forWorkspace('w1');
    await bridge.flags.forWorkspace('w1');
    expect(keyReads).toHaveLength(2);
    await app.close();
  });
});
