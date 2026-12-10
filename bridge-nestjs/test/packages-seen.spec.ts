import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERSION } from '../src/version';
import { createSignedIssuer } from './support/signed-issuer';
import { eventually, startApp } from './support/test-app';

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

  it('names bridge-nestjs, then auth-core, in Bridge-Client on every request with the app key (auth-core 1.0.0-alpha.34)', async () => {
    const issuer = await createSignedIssuer();
    // Every request the backend makes to Bridge, as it leaves: the revocation lanes it follows at start included.
    const sent: { path: string; key: string | null; client: string | null }[] = [];
    const watched = {
      ...issuer,
      fetch: ((input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input as RequestInfo, init);
        sent.push({ path: new URL(request.url).pathname, key: request.headers.get('x-api-key'), client: request.headers.get('bridge-client') });
        return issuer.fetch(input, init);
      }) as typeof fetch,
    };
    app = await startApp(watched);
    const withKey = () => sent.filter((each) => each.key !== null);
    await eventually(async () => expect(withKey().some((each) => each.path.includes('/revocations/'))).toBe(true));
    const expected = new RegExp(`^bridge-nestjs/${VERSION.replace(/\./g, '\\.')} auth-core/\\S+$`);
    for (const each of withKey()) expect(each.client).toMatch(expected);
    // The lanes are read with the app key only (TBP-1257): none without it.
    expect(sent.filter((each) => each.path.includes('/revocations/') && each.key === null)).toEqual([]);
  });
});
