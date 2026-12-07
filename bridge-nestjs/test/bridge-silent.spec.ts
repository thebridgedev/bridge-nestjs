import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createSignedIssuer } from './support/signed-issuer';
import { startApp } from './support/test-app';

// TBP-1188 / TBP-1041, with the real auth-core: a person's write needs Bridge's answer on the workspace (active, paid).
// When Bridge does not answer, auth-core gives up after 10 seconds, so the write answers 503 in time instead of hanging.
// The same line is a row of the backend credentials reference (conformance/backend-credentials.ts).
describe('Bridge does not answer', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it("a person's write answers 503 within auth-core's 10 second limit, never hangs", async () => {
    const issuer = await createSignedIssuer();
    let silent = false;
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const call = new Request(input, init);
      if (silent && new URL(call.url).pathname.includes('/ofrep/')) {
        // Bridge never answers: only the SDK's own limit ends the wait.
        return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
      }
      return issuer.fetch(call);
    }) as typeof fetch;
    app = await startApp(issuer, { fetch: fetchFn });
    const token = await issuer.personToken();
    silent = true;
    const started = Date.now();
    const answer = await request(app.getHttpServer()).post('/notes').set('authorization', `Bearer ${token}`).send({ text: 'hi' });
    const took = Date.now() - started;
    expect(answer.status).toBe(503);
    expect(answer.headers['retry-after']).toBe('5');
    expect(took).toBeGreaterThanOrEqual(9_000);
    expect(took).toBeLessThan(15_000);
  }, 30_000);
});
