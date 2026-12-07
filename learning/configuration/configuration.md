# Configuration Reference

### BridgeConfig type

```typescript
interface BridgeConfig {
  /** Your Bridge app ID (required) */
  appId: string;

  /** Base URL for the Bridge API. All endpoints are derived from this.
   *  @default 'https://api.thebridge.dev' */
  apiBaseUrl?: string;

  /** Guard configuration */
  guard?: GuardConfig;

  /** Enable debug logging (default: false) */
  debug?: boolean;

  /** Override the token-introspection URL for API token verification.
   *  API tokens are signed with a per-app secret your app never holds, so
   *  they're verified by POSTing them to the Bridge rather than locally.
   *  @default {apiBaseUrl}/account/api-token/introspect */
  introspectionUrl?: string;

  /** How long (ms) a successful API-token introspection is cached, keyed
   *  by token. 0 disables caching: every request introspects, so
   *  revocation is instant.
   *  @default 0 */
  introspectionCacheTtlMs?: number;

  /** Override the JWKS URL for user JWT verification.
   *  @default {apiBaseUrl}/auth/.well-known/jwks.json */
  userJwksUrl?: string;
}
```

`introspectionUrl` and `userJwksUrl` exist mainly for containers that can't reach the public `apiBaseUrl` from inside their own network (a Docker Compose setup resolving Bridge's API by an internal hostname, for instance). Leave them unset and they're derived automatically.

### BridgeModule.forRoot()

Static configuration:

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
        rules: [
          { match: '/health', public: true },
        ],
      },
    }),
  ],
})
export class AppModule {}
```

### BridgeModule.forRootAsync()

Async configuration with factory:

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
        apiBaseUrl: config.get<string>('BRIDGE_API_BASE_URL') || undefined,
        debug: config.get<string>('BRIDGE_DEBUG') === 'true',
        guard: {
          global: true,
          defaultAccess: 'protected',
          rules: [
            { match: '/health', public: true },
          ],
        },
      }),
    }),
  ],
})
export class AppModule {}
```

The `BridgeModuleAsyncOptions` type:

```typescript
interface BridgeModuleAsyncOptions {
  imports?: any[];
  inject?: any[];
  useFactory: (...args: any[]) => Promise<BridgeConfig> | BridgeConfig;
}
```

### Environment variables

Nothing is read from the environment automatically; `BridgeConfig` is always an object you build and pass in. The common pattern is reading from `process.env` yourself (directly in `forRoot`, or via `ConfigService` in `forRootAsync`):

| Variable | Description | Default |
|----------|-------------|---------|
| `BRIDGE_APP_ID` | Your Bridge app ID | (required) |
| `BRIDGE_API_BASE_URL` | Bridge API base URL | `https://api.thebridge.dev` |
| `BRIDGE_DEBUG` | Enable debug logging | `false` |

Example `.env` file:

```env
BRIDGE_APP_ID=your-app-id-here
BRIDGE_DEBUG=true
```

### Route rules reference

A route rule's `public: true` opens the route to everyone; without it the route needs a valid credential. Who gets the route is a flag: the rule's `featureFlag`, or `@RequireFlag` on the handler. The flag's rule says why (a privilege such as `privileges contains "users:write"`, a plan feature, a rollout).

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

Give `match` (REST) or `graphqlField` (GraphQL). The keys are bridge-svelte's where they mean the same (`match`, `public`, `featureFlag`). The older `path` (the same as `match`) and `privilege` (`'ANONYMOUS'` is `public: true`, `'AUTHENTICATED'` is a rule without `public`) still work, log once that they are deprecated, and go in the next major version.

**Examples:**

```typescript
BridgeModule.forRoot({
  appId: 'YOUR_APP_ID',
  guard: {
    global: true,
    defaultAccess: 'protected',
    rules: [
      // Public endpoints (no auth required)
      { match: '/health', public: true },
      { match: '/webhooks/*', public: true },

      // Any valid token (user JWT or API token)
      { match: '/api/status' },

      // Who gets it is a flag (e.g. `manage-users` ruled `privileges contains "users:write"`)
      { match: '/users/*', featureFlag: 'manage-users' },
      { match: '/account/subscription/*', featureFlag: 'manage-billing' },

      // GraphQL operation rules
      { graphqlField: 'Query.listUsers', featureFlag: 'manage-users' },
      { graphqlField: 'Mutation.deleteUser', featureFlag: 'manage-users' },
    ],
  },
})
```

> For a feature a plan sells, list it on the plans (`bridge plan feature add <plan> <feature>`) and rule the flag `bridge:billing.entitlement.<feature> eq true`.

### GuardConfig type reference

```typescript
interface GuardConfig {
  /** Enable global guard, applied to all routes (default: false) */
  global?: boolean;

  /** Default access level when no rule matches (default: 'protected') */
  defaultAccess?: 'public' | 'protected';

  /** Route rules for centralized configuration */
  rules?: RouteRule[];
}
```
