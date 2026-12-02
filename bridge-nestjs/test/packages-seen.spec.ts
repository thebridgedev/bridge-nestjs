import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERSION } from '../src/version';
import { createSignedIssuer } from './support/signed-issuer';
import { eventually, startApp } from './support/test-app';

// TBP-1048: a backend on bridge-nestjs says once at start, with the app key, that it runs bridge-nestjs, so the app's command
// center lists it although nobody signed in; auth-core, which came with it, is not said beside it (TBP-1047).
describe('the package a backend runs', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('VERSION is the package.json version', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it('says bridge-nestjs once at start, with the app key, no sign-in needed', async () => {
    const issuer = await createSignedIssuer();
    app = await startApp(issuer);
    const said = () => issuer.calls.filter((each) => each.method === 'POST' && new URL(each.url).pathname === '/v2/app-registry/packages-seen');
    await eventually(async () => expect(said().length).toBe(1));
    expect(said()[0]!.body).toEqual({ package: 'bridge-nestjs', version: VERSION });
    expect(said()[0]!.headers['x-api-key']).toBe('app-key-for-tests');
    expect(said()[0]!.headers['authorization']).toBeUndefined();
  });

  it('a backend still starts when Bridge refuses the report', async () => {
    const issuer = await createSignedIssuer();
    issuer.answer('POST', '/v2/app-registry/packages-seen', { status: 500 });
    app = await startApp(issuer);
    expect(app.getHttpServer()).toBeDefined();
  });
});
