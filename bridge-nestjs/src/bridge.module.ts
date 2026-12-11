import { DynamicModule, Global, Logger, Module, Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createBridgeServer, type BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { BridgeService } from './bridge.service';
import { BridgeAuthGuard } from './guards/bridge-auth.guard';
import { BridgeManagementService } from './management/management.service';
import { BridgeQuotaInterceptor } from './quota/quota.interceptor';
import { BridgeQuotaService } from './quota/quota.service';
import { BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleAsyncOptions, type BridgeModuleOptions } from './options';
import { BridgeMeterInterceptor } from './usage/meter';
import { VERSION } from './version';
import { BridgeWebhookGuard } from './webhooks/webhook.guard';

const EXPORTS = [BRIDGE_OPTIONS, BRIDGE_SERVER, BridgeService, BridgeAuthGuard, BridgeManagementService, BridgeMeterInterceptor, BridgeQuotaService, BridgeQuotaInterceptor, BridgeWebhookGuard];

/**
 * Settings not given are read from the environment: `BRIDGE_ISSUER`,
 * `BRIDGE_APP_KEY` and `BRIDGE_WEBHOOK_SECRETS` (comma-separated).
 */
export function resolveBridgeOptions(options: Partial<BridgeModuleOptions> = {}, env: Record<string, string | undefined> = process.env): BridgeModuleOptions {
  const secrets = (env['BRIDGE_WEBHOOK_SECRETS'] ?? '').split(',').map((secret) => secret.trim()).filter(Boolean);
  return {
    ...options,
    issuer: options.issuer || env['BRIDGE_ISSUER'] || '',
    ...(options.appKey === undefined && env['BRIDGE_APP_KEY'] ? { appKey: env['BRIDGE_APP_KEY'] } : {}),
    ...(options.webhookSecrets === undefined && secrets.length > 0 ? { webhookSecrets: secrets } : {}),
  };
}

/** Why `BridgeModule` will not start without the app key, and the fix (TBP-1288). */
const NO_APP_KEY =
  '[bridge] BridgeModule has no app key (appKey is empty), so every token check would be refused: Bridge gives the ' +
  "revocation list only to the app's own key. Pass `appKey`: your app's key (`bridge key create`), kept in the " +
  "server's secrets as BRIDGE_APP_KEY, which `BridgeModule.forRoot()` reads when `appKey` is not given. With " +
  '`forRootAsync`, return `appKey` from `useFactory` (for example `config.get(\'BRIDGE_APP_KEY\')`).';

function serverFor(options: BridgeModuleOptions): BridgeServer {
  if (typeof options.issuer !== 'string' || options.issuer === '') {
    throw new Error('BridgeModule needs the issuer: pass `issuer`, or set BRIDGE_ISSUER. It is the app\'s issuer, as the browser SDK takes it.');
  }
  // Without the app key the revocation list cannot be read and every token would be refused: say so when the app
  // starts, not as a refusal on each call. Building (`nest build`, tsc) never runs this; only starting the app does.
  if (typeof options.appKey !== 'string' || options.appKey.trim() === '') throw new Error(NO_APP_KEY);
  const logger = new Logger('Bridge');
  return createBridgeServer({
    issuer: options.issuer,
    appKey: options.appKey,
    ...(options.audience ? { audience: options.audience } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.maxLagMs === undefined ? {} : { maxLagMs: options.maxLagMs }),
    ...(options.strictLagMs === undefined ? {} : { strictLagMs: options.strictLagMs }),
    ...(options.revocationIntervalMs === undefined ? {} : { revocationIntervalMs: options.revocationIntervalMs }),
    ...(options.usageFlushMs === undefined ? {} : { usageFlushMs: options.usageFlushMs }),
    ...(options.usageStore === undefined ? {} : { usageStore: options.usageStore }),
    ...(options.maxQueuedReports === undefined ? {} : { maxQueuedReports: options.maxQueuedReports }),
    ...(options.maxQueuedAgeMs === undefined ? {} : { maxQueuedAgeMs: options.maxQueuedAgeMs }),
    ...(options.workspaceReadsTtlMs === undefined ? {} : { workspaceReadsTtlMs: options.workspaceReadsTtlMs }),
    // auth-core names bridge-nestjs in Bridge-Client on every request to Bridge with the app key, so the app's
    // command center lists this backend without anyone signing in. Information only.
    packages: [{ name: 'bridge-nestjs', version: VERSION }],
    log: (message, details) => (options.debug ? logger.debug(details === undefined ? message : `${message} ${JSON.stringify(details)}`) : undefined),
  });
}

/**
 * The Bridge in a NestJS app: token checks that follow the app's revocation
 * list, flag gates, "count this", the management client and webhook checks.
 *
 * @example
 *   BridgeModule.forRoot()        // BRIDGE_ISSUER, BRIDGE_APP_KEY, BRIDGE_WEBHOOK_SECRETS
 *   BridgeModule.forRoot({
 *     issuer: process.env.BRIDGE_ISSUER!,
 *     appKey: process.env.BRIDGE_APP_KEY,
 *     guard: { global: true },
 *   })
 */
@Global()
@Module({})
export class BridgeModule {
  static forRoot(given: Partial<BridgeModuleOptions> = {}): DynamicModule {
    const options = resolveBridgeOptions(given);
    const providers: Provider[] = [
      { provide: BRIDGE_OPTIONS, useValue: options },
      { provide: BRIDGE_SERVER, useFactory: serverFor, inject: [BRIDGE_OPTIONS] },
      ...this.common(),
    ];
    if (options.guard?.global) providers.push({ provide: APP_GUARD, useExisting: BridgeAuthGuard });
    return { module: BridgeModule, providers, exports: EXPORTS };
  }

  static forRootAsync(async: BridgeModuleAsyncOptions): DynamicModule {
    const providers: Provider[] = [
      {
        provide: BRIDGE_OPTIONS,
        useFactory: async (...args: unknown[]) => resolveBridgeOptions(await async.useFactory(...args)),
        inject: async.inject ?? [],
      },
      { provide: BRIDGE_SERVER, useFactory: serverFor, inject: [BRIDGE_OPTIONS] },
      ...this.common(),
      {
        provide: APP_GUARD,
        useFactory: (options: BridgeModuleOptions, guard: BridgeAuthGuard) => (options.guard?.global ? guard : { canActivate: () => true }),
        inject: [BRIDGE_OPTIONS, BridgeAuthGuard],
      },
    ];
    return { module: BridgeModule, imports: async.imports ?? [], providers, exports: EXPORTS };
  }

  private static common(): Provider[] {
    return [BridgeService, BridgeAuthGuard, BridgeManagementService, BridgeMeterInterceptor, BridgeQuotaService, BridgeQuotaInterceptor, BridgeWebhookGuard];
  }
}
