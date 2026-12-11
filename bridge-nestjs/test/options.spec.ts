import { Test } from '@nestjs/testing';
import { BridgeModule, resolveBridgeOptions } from '../src';

describe('module settings', () => {
  it('reads what is not given from the environment', () => {
    const env = { BRIDGE_ISSUER: 'https://bridge.example.test/identity-access/apps/app-acme', BRIDGE_APP_KEY: 'k', BRIDGE_WEBHOOK_SECRETS: 'whsec_new, whsec_old' };
    expect(resolveBridgeOptions({}, env)).toEqual({ issuer: env.BRIDGE_ISSUER, appKey: 'k', webhookSecrets: ['whsec_new', 'whsec_old'] });
    expect(resolveBridgeOptions({ issuer: 'https://other.example.test', appKey: 'given' }, env)).toMatchObject({ issuer: 'https://other.example.test', appKey: 'given' });
  });

  it('refuses to start without an issuer', async () => {
    const previous = process.env.BRIDGE_ISSUER;
    delete process.env.BRIDGE_ISSUER;
    try {
      await expect(Test.createTestingModule({ imports: [BridgeModule.forRoot()] }).compile()).rejects.toThrow(/BRIDGE_ISSUER/);
    } finally {
      if (previous !== undefined) process.env.BRIDGE_ISSUER = previous;
    }
  });

  describe('without the app key (TBP-1288)', () => {
    const ISSUER = 'https://bridge.example.test/identity-access/apps/app-acme';
    let previous: string | undefined;
    beforeEach(() => {
      previous = process.env.BRIDGE_APP_KEY;
      delete process.env.BRIDGE_APP_KEY;
    });
    afterEach(() => {
      if (previous === undefined) delete process.env.BRIDGE_APP_KEY;
      else process.env.BRIDGE_APP_KEY = previous;
    });

    it.each([
      ['none', {}],
      ['an empty one', { appKey: '' }],
      ['blanks', { appKey: '   ' }],
    ])('refuses to start with %s, saying why and how to fix it, instead of refusing every token', async (_, given) => {
      const failure = Test.createTestingModule({ imports: [BridgeModule.forRoot({ issuer: ISSUER, ...given })] }).compile();
      await expect(failure).rejects.toThrow(/^\[bridge\] BridgeModule has no app key/);
      const again = Test.createTestingModule({ imports: [BridgeModule.forRoot({ issuer: ISSUER, ...given })] }).compile();
      await expect(again).rejects.toThrow(/BRIDGE_APP_KEY.*forRootAsync/s);
    });

    it('refuses to start through forRootAsync too', async () => {
      const failure = Test.createTestingModule({ imports: [BridgeModule.forRootAsync({ useFactory: () => ({ issuer: ISSUER }) })] }).compile();
      await expect(failure).rejects.toThrow(/BridgeModule has no app key/);
    });

    it('starts with the key given, or from BRIDGE_APP_KEY', async () => {
      const given = await Test.createTestingModule({ imports: [BridgeModule.forRoot({ issuer: ISSUER, appKey: 'app-key-1' })] }).compile();
      await given.close();
      process.env.BRIDGE_APP_KEY = 'app-key-2';
      const fromEnv = await Test.createTestingModule({ imports: [BridgeModule.forRoot({ issuer: ISSUER })] }).compile();
      await fromEnv.close();
    });
  });
});
