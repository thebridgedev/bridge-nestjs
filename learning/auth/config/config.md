---
title: Configuration
description: The BridgeConfig options behind BridgeModule.forRoot/forRootAsync, covering the guard, verification-URL overrides, and route rules.
sidebar:
  label: NestJS
---

# Configuration

Everything auth-related in `@nebulr-group/bridge-nestjs` is wired up through one call: `BridgeModule.forRoot()` (static) or `BridgeModule.forRootAsync()` (when a value has to come from `ConfigService` or another async source).

```typescript
import { Module } from '@nestjs/common';
import { BridgeModule } from '@nebulr-group/bridge-nestjs';

@Module({
  imports: [
    BridgeModule.forRoot({
      appId: 'YOUR_APP_ID',
      guard: {
        global: true,
        defaultAccess: 'protected',
        rules: [{ match: '/health', public: true }],
      },
    }),
  ],
})
export class AppModule {}
```

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BridgeModule } from '@nebulr-group/bridge-nestjs';

@Module({
  imports: [
    ConfigModule.forRoot(),
    BridgeModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        appId: config.get<string>('BRIDGE_APP_ID'),
        debug: config.get<string>('BRIDGE_DEBUG') === 'true',
        guard: { global: true, defaultAccess: 'protected' },
      }),
    }),
  ],
})
export class AppModule {}
```

Both register the same providers (`BridgeConfigService`, `JwksService`, `FeatureFlagService`, `BridgeAuthGuard`, `BridgeHttpService`, `BridgeService`); `forRootAsync` just resolves the config object (and, separately, whether the global guard is enabled) at runtime instead of at import time.

## `BridgeConfig`: all options

```typescript
interface BridgeConfig {
  /** Your Bridge app ID (required) */
  appId: string;

  /** Base URL for the Bridge API. All endpoints are derived from this.
   *  @default 'https://api.thebridge.dev' */
  apiBaseUrl?: string;

  /** Guard configuration (see below) */
  guard?: GuardConfig;

  /** Enable debug logging (default: false) */
  debug?: boolean;

  /** Override the token-introspection URL used to verify API tokens.
   *  @default {apiBaseUrl}/account/api-token/introspect */
  introspectionUrl?: string;

  /** How long (ms) a successful API-token introspection is cached, keyed
   *  by token. 0 disables caching, so every request introspects and
   *  revocation is instant.
   *  @default 0 */
  introspectionCacheTtlMs?: number;

  /** Override the JWKS URL used to verify user JWTs.
   *  @default {apiBaseUrl}/auth/.well-known/jwks.json */
  userJwksUrl?: string;
}
```

The two credential types verify differently, and the overrides mirror that split. User JWTs are verified **locally** against Bridge's JWKS keyset (`userJwksUrl`); API tokens are signed with a per-app secret your app never holds, so they're verified **remotely** by POSTing them to Bridge's introspection endpoint (`introspectionUrl`). Both URL overrides exist for one reason in practice: a container that can't reach the public `apiBaseUrl` from inside its own network (a Docker Compose setup resolving Bridge's API by an internal hostname, for instance). Leave them unset and they're derived automatically. See [API tokens](/auth/api-tokens/) and [Logging in and logging out](/auth/user-token/logging-in-and-out/) for how each verification path behaves.

`introspectionCacheTtlMs` trades revocation latency for fewer network calls: with the default `0`, every API-token request introspects (a revoked token fails on its very next call); with a positive TTL, a just-revoked token can keep passing for up to that long.

## `GuardConfig`: turning the guard on

```typescript
interface GuardConfig {
  /** Register BridgeAuthGuard as a global guard, applied to every route (default: false) */
  global?: boolean;

  /** Access level when no route rule matches (default: 'protected') */
  defaultAccess?: 'public' | 'protected';

  /** Centralized route rules (see below) */
  rules?: RouteRule[];
}
```

Without `global: true`, nothing is protected automatically; you'd apply `BridgeAuthGuard` with `@UseGuards()` per-controller or per-route instead. Most apps set `global: true` and then punch holes for public routes with `@Public()` or a `public: true` rule, rather than the other way around. See [Route guards](/auth/securing/route-guards/) for the full precedence order (`@Public()` → `public: true` rule → `defaultAccess` → credential check → the rest).

## `RouteRule`: centralized rules instead of decorating every controller

```typescript
interface RouteRule {
  /** An HTTP route as declared, `*` one segment, `**` any number (e.g. "/account/subscription/**") */
  match?: string;
  /** A GraphQL resolver as `Type.field` (e.g. "Query.listUsers") */
  graphqlField?: string;
  /** Limit a `match` rule to one HTTP method */
  method?: string;
  /** Open to everyone, as @Public(). Without it the route needs a valid credential. */
  public?: boolean;
  /** Who gets the route: a flag whose rule says why.
   *  Off → 402 FEATURE_NOT_IN_PLAN / 403 FEATURE_OFF. */
  featureFlag?: FeatureFlagRequirement;
}
```

Give `match` for REST or `graphqlField` for GraphQL; they are matched independently (a REST request only ever matches on `match`, a GraphQL request only on `graphqlField`). Rules are evaluated in array order; the first match wins. The keys are bridge-svelte's where they mean the same (`match`, `public`, `featureFlag`). The older `path` (the same as `match`) and `privilege` (`'ANONYMOUS'` is `public: true`, `'AUTHENTICATED'` is a rule without `public`) still work, log once that they are deprecated, and go in the next major version.

```typescript
BridgeModule.forRoot({
  appId: 'YOUR_APP_ID',
  guard: {
    global: true,
    defaultAccess: 'protected',
    rules: [
      { match: '/health', public: true },
      { match: '/webhooks/*', public: true },
      { match: '/api/status' },
      { match: '/users/*', featureFlag: 'manage-users' },
      { match: '/account/subscription/*', featureFlag: 'manage-billing' },
      { graphqlField: 'Query.listUsers', featureFlag: 'manage-users' },
      { graphqlField: 'Mutation.deleteUser', featureFlag: 'manage-users' },
    ],
  },
})
```

**Who gets a route is a flag.** `public` only says whether the route needs a signed-in caller; `featureFlag` (or `@RequireFlag()` on the handler) decides who gets it, and the flag's rule says why, e.g. `privileges contains "users:write"` for `manage-users`. See [Gate with feature flags](/auth/roles/gate-with-flags/).

## Environment variables

Nothing here is read from the environment automatically; `BridgeConfig` is always an object you build and pass in. The common pattern is reading from `process.env` yourself (directly in `forRoot`, or via `ConfigService` in `forRootAsync`):

```env
BRIDGE_APP_ID=your-app-id-here
BRIDGE_DEBUG=true
```

```typescript
BridgeModule.forRoot({
  appId: process.env.BRIDGE_APP_ID!,
  debug: process.env.BRIDGE_DEBUG === 'true',
})
```

## `BridgeModuleAsyncOptions`

```typescript
interface BridgeModuleAsyncOptions {
  imports?: any[];
  inject?: any[];
  useFactory: (...args: any[]) => Promise<BridgeConfig> | BridgeConfig;
}
```

Standard Nest async-provider shape: `useFactory` can return a `Promise<BridgeConfig>` if resolving it needs an `await` (fetching a secret at startup, for instance).
