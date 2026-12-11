import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BridgeModule, BridgeService, type RouteRule } from '../src';
import { createSignedIssuer, type SignedIssuer } from './support/signed-issuer';

/**
 * A route rule's `method` (TBP-1288). The router runs a GET handler for HEAD too (Express and Fastify both do), so a
 * rule for GET covers HEAD: otherwise a HEAD request would run the gated handler without the rule's flag gate. The
 * path is matched like any rule: case, a trailing slash, repeated slashes and escapes cannot steer around it.
 */
const ran: string[] = [];

@Controller()
class Routes {
  @Get('reports')
  reports() {
    ran.push('reports');
    return { ok: true };
  }

  @Post('reports')
  writeReport() {
    ran.push('write');
    return { ok: true };
  }

  @Get('files/:name')
  file() {
    ran.push('file');
    return { ok: true };
  }
}

async function start(issuer: SignedIssuer, rules: RouteRule[], defaultAccess: 'public' | 'protected'): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [BridgeModule.forRoot({ issuer: issuer.issuer, appKey: 'app-key-for-tests', fetch: issuer.fetch, revocationIntervalMs: 50, usageFlushMs: 20, guard: { global: true, defaultAccess, rules } })],
    controllers: [Routes],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  await app.get(BridgeService).ready;
  return app;
}

describe('route rules with a method (TBP-1288)', () => {
  let issuer: SignedIssuer;
  let app: INestApplication | undefined;
  let token: string;

  beforeEach(async () => {
    ran.length = 0;
    issuer = await createSignedIssuer();
    token = await issuer.personToken();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  const call = (method: 'get' | 'head' | 'post', path: string, bearer?: string) => {
    const made = request(app!.getHttpServer())[method](path);
    return bearer === undefined ? made : made.set('authorization', `Bearer ${bearer}`);
  };

  for (const method of ['GET', 'get', 'Get']) {
    it(`a ${method} rule's flag gate covers HEAD, which runs the same handler (open app)`, async () => {
      app = await start(issuer, [{ match: '/reports', method, featureFlag: 'reports' }], 'public');
      expect((await call('head', '/reports')).status).toBe(401);
      expect((await call('head', '/reports', token)).status).toBe(403);
      expect(ran).toEqual([]);
      issuer.setFlags('user-alice', [{ key: 'reports', value: true }]);
      expect((await call('head', '/reports', token)).status).toBe(200);
      expect(ran).toEqual(['reports']);
    });
  }

  it("a GET rule's flag gate covers HEAD for a signed-in caller without the flag (protected app)", async () => {
    app = await start(issuer, [{ match: '/reports', method: 'GET', featureFlag: 'reports' }], 'protected');
    expect((await call('head', '/reports', token)).status).toBe(403);
    expect((await call('get', '/reports', token)).status).toBe(403);
    expect(ran).toEqual([]);
  });

  it('a public GET rule opens HEAD too, and nothing else', async () => {
    app = await start(issuer, [{ match: '/reports', method: 'GET', public: true }], 'protected');
    expect((await call('head', '/reports')).status).toBe(200);
    expect((await call('get', '/reports')).status).toBe(200);
    expect((await call('post', '/reports')).status).toBe(401);
  });

  it('a HEAD rule covers only HEAD, and a POST rule never covers GET or HEAD', async () => {
    app = await start(issuer, [
      { match: '/reports', method: 'HEAD', featureFlag: 'reports' },
      { match: '/reports', method: 'POST', public: true },
    ], 'public');
    expect((await call('head', '/reports', token)).status).toBe(403);
    expect((await call('get', '/reports')).status).toBe(200);
    expect((await call('post', '/reports')).status).toBe(201);
  });

  it('a GET rule is matched on the route, whatever case, slashes or escapes the client sends, for HEAD and GET', async () => {
    app = await start(issuer, [{ match: '/files/*', method: 'GET', featureFlag: 'reports' }], 'public');
    for (const path of ['/files/a', '/FILES/a', '/Files/a/', '//files/a', '/files//a', '/%66iles/a', '/files/%2e%2e', '/files/a%2Fb']) {
      for (const method of ['head', 'get'] as const) {
        const answer = await call(method, path);
        // 404 when the router finds no route: no handler runs either way.
        expect([`${method} ${path}`, [401, 404].includes(answer.status)]).toEqual([`${method} ${path}`, true]);
      }
    }
    expect(ran).toEqual([]);
  });
});
