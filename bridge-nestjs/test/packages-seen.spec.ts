import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERSION } from '../src/version';
import { createSignedIssuer } from './support/signed-issuer';
import { startApp } from './support/test-app';

// TBP-1048, TBP-1257: a backend on bridge-nestjs names bridge-nestjs in Bridge-Client on every request to Bridge with the
// app key, so the app's command center lists it although nobody signed in. Bridge took away the separate report.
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

  it('sends no packages report: Bridge lists no such endpoint any more', async () => {
    const issuer = await createSignedIssuer();
    app = await startApp(issuer);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(issuer.calls.filter((each) => new URL(each.url).pathname.endsWith('/packages-seen'))).toEqual([]);
  });

  // Needs the auth-core release that sends the header (1.0.0-alpha.34, not yet published in TBP-1257 part D).
  it.todo('names bridge-nestjs, then auth-core, in Bridge-Client on every request with the app key');
});
