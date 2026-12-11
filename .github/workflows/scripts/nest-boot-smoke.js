// Boots a real Nest app with the Bridge guard: a @Public() route answers 200,
// a protected one 401, both under a global prefix (TBP-760, TBP-540, TBP-935).
// The app key is required: without it the app refuses to start (TBP-1288).
require('reflect-metadata');
const { Module, Controller, Get } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { BridgeModule, Public } = require('@nebulr-group/bridge-nestjs');

// Nothing here needs the network: the issuer is only read when a token has to
// be verified, and a request with no token is refused before that.
const ISSUER = 'http://127.0.0.1:9/identity-access/apps/install-smoke';
// A stand-in key: nothing here reaches Bridge, so it is never checked.
const APP_KEY = 'install-smoke-app-key';

class AppController {
  health() { return { ok: true }; }
  secret() { return { secret: true }; }
}
const method = (name, ...decorators) => {
  const descriptor = Object.getOwnPropertyDescriptor(AppController.prototype, name);
  for (const d of decorators) d(AppController.prototype, name, descriptor);
};
method('health', Get('health'), Public());
method('secret', Get('secret'));
Controller()(AppController);

const moduleWith = (options) => {
  class AppModule {}
  Module({
    imports: [BridgeModule.forRoot({ issuer: ISSUER, guard: { global: true, defaultAccess: 'protected' }, ...options })],
    controllers: [AppController],
  })(AppModule);
  return AppModule;
};

(async () => {
  delete process.env.BRIDGE_APP_KEY;
  const refused = await NestFactory.create(moduleWith({}), { logger: false, abortOnError: false }).then(
    async (started) => { await started.close(); return null; },
    (error) => error,
  );
  console.log(`without the app key: ${refused === null ? 'started' : 'refused to start'}`);
  if (refused === null || !/BridgeModule has no app key/.test(String(refused.message))) process.exit(1);

  const app = await NestFactory.create(moduleWith({ appKey: APP_KEY }), { logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.listen(0);
  const base = await app.getUrl();
  const health = await fetch(`${base}/api/health`);
  const secret = await fetch(`${base}/api/secret`);
  await app.close();
  console.log(`health=${health.status} secret=${secret.status}`);
  if (health.status !== 200 || secret.status !== 401) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
