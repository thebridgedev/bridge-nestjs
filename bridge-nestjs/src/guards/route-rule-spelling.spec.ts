import 'reflect-metadata';

// jose is ESM-only; mock it so CJS jest can load the module graph
jest.mock('jose', () => ({
  createRemoteJWKSet: jest.fn(),
  jwtVerify: jest.fn(),
  errors: {
    JWTExpired: class extends Error {},
    JWTInvalid: class extends Error {},
    JWKSNoMatchingKey: class extends Error {},
    JWTClaimValidationFailed: class extends Error {},
  },
}));

import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BridgeAuthGuard } from './bridge-auth.guard';
import { BridgeConfigService } from '../services/bridge-config.service';
import { JwksService } from '../services/jwks.service';
import { FeatureFlagService } from '../services/feature-flag.service';

/**
 * TBP-1300 — Express (under NestJS) routes /REPORTS, /Reports and /reports/
 * to the /reports handler. A route rule must reach those spellings too, or the
 * handler runs past it. These tests use the REAL BridgeConfigService so the
 * rule matching is what is under test.
 */

const mockClaims = {
  sub: 'user-1',
  email: 'test@example.com',
  email_verified: true,
  preferred_username: 'test',
  name: 'Test User',
  tid: 'tenant-1',
  role: 'USER',
};

function makeContext(path: string, method: string, headers: Record<string, string> = {}): ExecutionContext {
  const request: any = { path, method, headers };
  const response: any = { setHeader: jest.fn() };
  const handler = jest.fn();
  const classRef = jest.fn();
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    getHandler: () => handler,
    getClass: () => classRef,
    getType: () => 'http',
  } as unknown as ExecutionContext;
}

const RULES = [
  { path: '/reports', privilege: 'AUTHENTICATED' as const, featureFlag: 'reports' },
  { path: '/admin/*', privilege: 'AUTHENTICATED' as const, featureFlag: 'admin' },
];

const SPELLINGS = [
  '/reports',
  '/REPORTS',
  '/Reports',
  '/reports/',
  '/REPORTS/',
  '/admin/users',
  '/ADMIN/users',
  '/Admin/Users/',
  '/admin/users/',
];
const METHODS = ['GET', 'HEAD', 'POST'];

describe.each(['public', 'protected'] as const)('route rule spellings (TBP-1300), defaultAccess %s', (defaultAccess) => {
  let guard: BridgeAuthGuard;
  let jwksService: jest.Mocked<JwksService>;
  let featureFlagService: jest.Mocked<FeatureFlagService>;

  beforeEach(() => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as any as Reflector;
    const configService = new BridgeConfigService({
      appId: 'test-app-id',
      guard: { defaultAccess, rules: RULES },
    } as any);
    jwksService = { verifyToken: jest.fn(), verifyApiToken: jest.fn() } as any;
    featureFlagService = { evaluateRequirement: jest.fn() } as any;
    guard = new BridgeAuthGuard(reflector, configService, jwksService, featureFlagService);
  });

  for (const method of METHODS) {
    for (const path of SPELLINGS) {
      it(`${method} ${path} without a credential → 401`, async () => {
        await expect(guard.canActivate(makeContext(path, method))).rejects.toThrow(UnauthorizedException);
      });

      it(`${method} ${path} signed in without the flag → 403`, async () => {
        jwksService.verifyToken.mockResolvedValue(mockClaims as any);
        featureFlagService.evaluateRequirement.mockResolvedValue(false);
        await expect(
          guard.canActivate(makeContext(path, method, { authorization: 'Bearer token' })),
        ).rejects.toThrow(ForbiddenException);
        expect(featureFlagService.evaluateRequirement).toHaveBeenCalledWith(
          path.toLowerCase().startsWith('/admin') ? 'admin' : 'reports',
          'token',
        );
      });
    }
  }
});

describe('route rule spellings (TBP-1300), an ANONYMOUS rule', () => {
  // The stricter decision wins: another spelling never makes a route LESS
  // protected than defaultAccess. /HEALTH stays behind defaultAccess, as before.
  it('opens its exact path; other spellings keep defaultAccess protected', async () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as any as Reflector;
    const configService = new BridgeConfigService({
      appId: 'test-app-id',
      guard: { defaultAccess: 'protected', rules: [{ path: '/health', privilege: 'ANONYMOUS' }] },
    } as any);
    const jwksService = { verifyToken: jest.fn(), verifyApiToken: jest.fn() } as any;
    const guard = new BridgeAuthGuard(reflector, configService, jwksService, { evaluateRequirement: jest.fn() } as any);
    await expect(guard.canActivate(makeContext('/health', 'GET'))).resolves.toBe(true);
    for (const path of ['/HEALTH', '/health/', '/other']) {
      await expect(guard.canActivate(makeContext(path, 'GET'))).rejects.toThrow(UnauthorizedException);
    }
  });
});
