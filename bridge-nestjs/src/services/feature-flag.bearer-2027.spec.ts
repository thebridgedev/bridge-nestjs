// TBP-918 — where the person's token goes when bridge-nestjs 0.x evaluates a
// flag. Bridge 2027 (which publishes the app's discovery document) takes it only
// as `Authorization: Bearer` and refuses it in the body; today's bridge-api
// reads it from the body only, so there the request stays exactly as before.
//
// Discovery is cached per process for each (API, app), so every test uses its
// own app id.

import 'reflect-metadata';

jest.mock('jose', () => ({
  createRemoteJWKSet: jest.fn(),
  jwtVerify: jest.fn(),
  decodeJwt: jest.fn(),
  errors: {
    JWTExpired: class extends Error {},
    JWTInvalid: class extends Error {},
    JWKSNoMatchingKey: class extends Error {},
    JWTClaimValidationFailed: class extends Error {},
  },
}));

import { ExecutionContext } from '@nestjs/common';

import { BridgeAuthGuard } from '../guards/bridge-auth.guard';
import { REQUIRED_FEATURE_FLAG_KEY } from '../decorators/require-feature-flag.decorator';
import { FeatureFlagService } from './feature-flag.service';
import { BridgeConfigService } from './bridge-config.service';

const ORIGIN = 'http://bridge.test';
const TOKEN = 'header.payload-of-a-valid-user.signature';

afterEach(() => jest.restoreAllMocks());

let nextApp = 0;
function newAppId(): string {
  nextApp += 1;
  return `app-${nextApp}`;
}

function configFor(appId: string): any {
  return {
    log: jest.fn(),
    appId,
    // As BridgeConfigService resolves it: the old API under /legacy.
    apiBaseUrl: `${ORIGIN}/legacy`,
    cloudViewsBaseUrl: `${ORIGIN}/legacy/cloud-views`,
    findMatchingRule: jest.fn().mockReturnValue({ path: '/x/*', privilege: 'AUTHENTICATED' }),
    defaultAccess: 'protected',
    manageRoute: '/subscription',
  };
}

function discoveryDoc(appId: string): Record<string, unknown> {
  const issuer = `${ORIGIN}/identity-access/apps/${appId}`;
  return {
    issuer,
    jwks_uri: `${issuer}/jwks`,
    bridge_access_token_audience: ORIGIN,
    bridge_app: appId,
  };
}

interface Call {
  url: string;
  init: RequestInit;
}

/**
 * A fake Bridge. On 2027 it publishes the app's discovery document and, like
 * Bridge 2027, refuses (401) an evaluation without a Bearer token or with a
 * token in the body. Today's bridge-api has no discovery document and reads the
 * token from the body only.
 */
function fakeBridge(appId: string, on2027: boolean): Call[] {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation((async (input: unknown, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
    if (url === `${ORIGIN}/identity-access/apps/${appId}/.well-known/openid-configuration`) {
      return on2027 ? json(200, discoveryDoc(appId)) : json(404, {});
    }
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = JSON.parse(String(init.body ?? '{}'));
    const authorized = on2027
      ? headers.Authorization === `Bearer ${TOKEN}` && !('accessToken' in body)
      : body.accessToken === TOKEN && !headers.Authorization;
    if (!authorized) return json(401, { message: 'Unauthorized' });
    if (url.includes('/flags/bulkEvaluate/')) {
      return json(200, { flags: [{ flag: 'reports', evaluation: { enabled: true } }] });
    }
    if (url.includes('/flags/evaluate/')) return json(200, { enabled: true });
    return json(404, {});
  }) as any);
  return calls;
}

const evaluations = (calls: Call[]) => calls.filter((c) => c.url.includes('/cloud-views/flags/'));

describe('FeatureFlagService on Bridge 2027 (TBP-918)', () => {
  it('bulkEvaluate sends the token as Authorization: Bearer, none in the body', async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, true);
    const flags = await new FeatureFlagService(configFor(appId) as BridgeConfigService).bulkEvaluate(TOKEN);

    expect(flags.get('reports')).toBe(true);
    const [call] = evaluations(calls);
    expect(call.url).toBe(`${ORIGIN}/legacy/cloud-views/flags/bulkEvaluate/${appId}`);
    expect((call.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(call.init.body))).toEqual({});
    expect(String(call.init.body)).not.toContain(TOKEN);
  });

  it('a single evaluation (forceLive) sends the token as Authorization: Bearer, none in the body', async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, true);
    const enabled = await new FeatureFlagService(configFor(appId) as BridgeConfigService).isEnabled('reports', TOKEN, true);

    expect(enabled).toBe(true);
    const [call] = evaluations(calls);
    expect(call.url).toBe(`${ORIGIN}/legacy/cloud-views/flags/evaluate/${appId}/reports`);
    expect((call.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(call.init.body))).toEqual({});
    expect(String(call.init.body)).not.toContain(TOKEN);
  });

  it('asks for the discovery document once, at the API root (not under /legacy)', async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, true);
    const service = new FeatureFlagService(configFor(appId) as BridgeConfigService);
    await service.bulkEvaluate(TOKEN);
    await service.isEnabled('reports', TOKEN, true);

    const discovery = calls.filter((c) => c.url.includes('/.well-known/'));
    expect(discovery.map((c) => c.url)).toEqual([`${ORIGIN}/identity-access/apps/${appId}/.well-known/openid-configuration`]);
  });
});

describe("FeatureFlagService on today's bridge-api (unchanged)", () => {
  it('bulkEvaluate sends the token in the body, no Authorization header', async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, false);
    const flags = await new FeatureFlagService(configFor(appId) as BridgeConfigService).bulkEvaluate(TOKEN);

    expect(flags.get('reports')).toBe(true);
    const [call] = evaluations(calls);
    expect(call.init).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: TOKEN }),
    });
  });

  it('a single evaluation (forceLive) sends the token in the body, no Authorization header', async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, false);
    const enabled = await new FeatureFlagService(configFor(appId) as BridgeConfigService).isEnabled('reports', TOKEN, true);

    expect(enabled).toBe(true);
    const [call] = evaluations(calls);
    expect(call.init).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: TOKEN }),
    });
  });
});

describe('BridgeAuthGuard flag rules on Bridge 2027 (TBP-918)', () => {
  function guardFor(appId: string) {
    const configService = configFor(appId);
    const reflector: any = { getAllAndOverride: jest.fn().mockReturnValue(undefined) };
    const claims = { sub: 'user-1', tid: 'tenant-1', role: 'USER', email: 'u@x.test' };
    const jwks: any = { verifyToken: jest.fn().mockResolvedValue(claims), verifyApiToken: jest.fn() };
    const guard = new BridgeAuthGuard(reflector, configService, jwks, new FeatureFlagService(configService));
    return { guard, reflector, configService };
  }

  function ctx(): ExecutionContext {
    const request: any = { path: '/x/y', method: 'GET', headers: { authorization: `Bearer ${TOKEN}` } };
    return {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader: jest.fn() }) }),
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
      getType: () => 'http',
    } as unknown as ExecutionContext;
  }

  it('@RequireFeatureFlag passes for a valid user', async () => {
    const appId = newAppId();
    fakeBridge(appId, true);
    const { guard, reflector } = guardFor(appId);
    reflector.getAllAndOverride.mockImplementation((key: string) => (key === REQUIRED_FEATURE_FLAG_KEY ? 'reports' : undefined));
    await expect(guard.canActivate(ctx())).resolves.toBe(true);
  });

  it("a route rule's featureFlag passes for a valid user", async () => {
    const appId = newAppId();
    const calls = fakeBridge(appId, true);
    const { guard, configService } = guardFor(appId);
    configService.findMatchingRule.mockReturnValue({ path: '/x/*', privilege: 'AUTHENTICATED', featureFlag: 'reports' });
    await expect(guard.canActivate(ctx())).resolves.toBe(true);
    expect(evaluations(calls).length).toBeGreaterThan(0);
  });
});
