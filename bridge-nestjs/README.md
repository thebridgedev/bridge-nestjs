# @nebulr-group/bridge-nestjs

The Bridge for NestJS backends: every request's access token checked against the app's key set and its revocation list, flag-gated endpoints, "count this", a management client and webhook checks, as one module, a guard and decorators.

> 1.0 is in alpha (`npm i @nebulr-group/bridge-nestjs@alpha`). It works with the new Bridge only. Upgrading from 0.x? See [Upgrading to 1.0](#upgrading-from-0x).

## Install

```bash
npm i @nebulr-group/bridge-nestjs@alpha
```

**Supported versions:** NestJS 10, 11 and 12, on Node 20.19 or later (peer ranges `@nestjs/common ^10.0.0 || ^11.0.0 || ^12.0.0`, `@nestjs/core ^10.0.0 || ^11.0.0 || ^12.0.0`; `engines.node >=20.19.0`). The oldest and newest are installed and booted from the packed package before every publish.

## Set up

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { BridgeModule } from '@nebulr-group/bridge-nestjs';

@Module({
  imports: [BridgeModule.forRoot({ guard: { global: true } })],
})
export class AppModule {}
```

| Setting | Environment | What it is |
|---|---|---|
| `issuer` | `BRIDGE_ISSUER` | Your app's issuer, the same one your frontend uses. Everything else (key set, revocation list, API addresses) is read from it. |
| `appKey` | `BRIDGE_APP_KEY` | Your app's own key. Token checks read the app's revocation list with it (Bridge serves it to the app's own key only), so the guard needs it; also "count this" and the management client. Required: the app refuses to start without it, rather than refuse every token. Server only. |
| `webhookSecrets` | `BRIDGE_WEBHOOK_SECRETS` | Your webhook signing secret; two, comma-separated, while a rotation's overlap lasts. |

With `guard: { global: true }` every route needs a valid credential unless it says `@Public()`.

## Who is calling

```ts
import { Controller, Get } from '@nestjs/common';
import { CurrentActor, Public, type Actor } from '@nebulr-group/bridge-nestjs';

@Controller()
export class MeController {
  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return actor; // { kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }
  }

  @Public()
  @Get('status')
  status() {
    return { ok: true };
  }
}
```

`role` and `privileges` come from the verified credential: a person's from their token, a job's privileges from its token, a key's as Bridge answered when it checked the key; a job and a key have no role (null). They are for display and your own choices: every gate is best made a feature flag, whose rule says why (a privilege, a plan feature or a rollout) and which the owner can change in the dashboard without a code change. They change at the next token renewal (minutes), not at once.

The guard checks `Authorization: Bearer <token>` (a person's access token) or `x-api-key` (a personal, service account or app key):

- the signature against your app's key set, the issuer, the audience and the expiry;
- your app's revocation list, followed every 2 seconds: a session that ended, a member who was removed or a key that was revoked is refused within seconds, not when the token expires;
- writes (POST, PUT, PATCH, DELETE) against a list at most 30 seconds behind. Mark a sensitive read `@Strict()`, or relax a write with `@Strict(false)`.

While Bridge cannot be checked the guard answers `503` with `Retry-After`, never yes. A refused credential gets `401` with `WWW-Authenticate`.

`@AcceptAuth('jwt')` takes only a person's token; `@AcceptAuth('api_token')` only a key; `@AcceptAuth('any')`, the default, either (`'both'` is the older word for it). When both headers come, only the accepted one is read; on a route for either, the token decides.

**Checking inside a handler: `require`.** `BridgeService.require(request, options)` is the same check as the guard, for code the guard does not cover or a second gate inside a handler. It takes a route rule's keys: `accept`, `featureFlag`, `public` (and `strict`). It returns the caller, or throws the refusal the guard would have answered (401, 403 `KEY_ROUTE_NOT_OPEN`, the feature refusal, 402/403 for a locked or inactive workspace, 503), which Nest answers as it is.

```ts
constructor(private readonly bridge: BridgeService) {}

@Public()
@Post('export')
async export(@Req() request: Request) {
  const caller = await this.bridge.require(request, { featureFlag: 'reports' });
  …
}
```

`require` is the one server sign-in check in every Bridge package (naming table D3); `BridgeService.verify(request)` stays the low-level credential check with no route rules. What the guard and `require` accept and refuse is the backend credentials reference every backend package meets, as rows: [`test/conformance/backend-credentials.ts`](test/conformance/backend-credentials.ts) (TBP-412).

**A key is refused on a route no flag gates.** A request with `x-api-key` reaches a route only when `@RequireFlag` (or a rule's `featureFlag`) gates it and the flag is on for the key, so put the key's privilege in the flag's rule; or when you open the route on purpose with `@Public()`, a `public: true` rule or `guard.defaultAccess: 'public'`. Otherwise the answer is `403` with `code: 'KEY_ROUTE_NOT_OPEN'`. A person's request is not affected.

```ts
@RequireFlag('reports')   // the flag's rule: the key's privilege
@Get('reports')
reports() { … }

@Public()                 // open to everyone, keys too
@Get('status')
status() { … }
```

The Actor has no role and no privileges on purpose: gate with a flag.

**Flags on a public route.** A route nobody signed in to (`@Public()`) still reads flags. Bridge answers as it does for any visitor: the flags you marked **public** in Control Center, and nothing else. A flag you did not mark public is absent, so `@RequireFlag` on it refuses (`403 FEATURE_OFF`) and `@Flag(key, fallback)` gives its fallback. Nothing is sent with the question, so your app key never speaks for a stranger. The same goes for a credential that does not check out on a public route. A person or a key that does check out gets its own results, as on any route.

```ts
@Public()
@RequireFlag('signup-banner')   // a public flag: visible without signing in
@Get('banner')
banner() { … }

@Public()
@Get('home')
home(@Flag('home-hero', 'classic') hero: string) { … }
```

For code with no request (a job, a startup task), `BridgeService.flags.forVisitor({ country: 'SE' })` gives the same results. What you pass are facts your server knows; never pass what the caller sent as a fact. An answer is kept for ten seconds per set of facts, so a busy public route does not ask Bridge each time. While Bridge cannot answer, every flag gives its fallback and the route is still served. Needs the `@nebulr-group/bridge-auth-core` alpha that follows 1.0.0-alpha.11.

## Every gate is a flag

```ts
import { RequireFlag, Flag } from '@nebulr-group/bridge-nestjs';

@RequireFlag('reports')
@Get('reports')
reports(@Flag('reports-page-size', 20) pageSize: number) { … }
```

The flag's rule in Bridge says why: a privilege, a plan feature, a rollout, and the owner can change it in the dashboard without a code change. Your code never reads the plan to decide; the Actor's `role` and `privileges` are for display and your own choices. `@RequireFlag({ any: [...] })` and `{ all: [...] }` take several.

A refusal says why:

| Status | `code` | When |
|---|---|---|
| 402 | `FEATURE_NOT_IN_PLAN` | A plan feature keeps the flag off: an upgrade would turn it on. `feature` names it, `fix` is your `manageRoute`. |
| 403 | `FEATURE_OFF` | Anything else. |

Flags are worked out by Bridge for the caller: the person whose token came with the request, or the key. A key passes a gate when the flag's rule matches the key's privileges, and gets `403 FEATURE_OFF` when it does not. `@Flags()` gives the whole set; `BridgeService.flags.forRequest(request)` the same outside a decorator.

Route rules do the same from one list:

```ts
guard: {
  global: true,
  rules: [
    { match: '/webhooks/**', public: true },
    { match: '/beta/**', featureFlag: 'beta' },
    { match: '/reports/*', featureFlag: 'reports' },
    { graphqlField: 'Query.catalog', public: true },
    { graphqlField: 'Mutation.deleteNote', featureFlag: 'notes-delete' },
  ],
}
```

A `match` rule is matched against the route the router picked for the request, as you declared it (`/reports/:id`, with any global prefix), ignoring case and a trailing slash. The URL the client sent never decides, so `/BETA`, `/beta/` or `/%62eta` cannot get past a `/beta` rule. `*` is one segment and `**` any number, so `/reports/*` covers `@Get('reports/:id')`. A rule's `method` (`{ match: '/reports/*', method: 'GET', featureFlag: 'reports' }`) ignores case, and `GET` covers `HEAD` too, since the router runs the GET handler for a HEAD request.

A GraphQL call is matched by `graphqlField` rules only, on the resolver it runs: `Type.field` from your schema. Each field a document asks for is checked on its own, so the operation's name, which the client chooses, cannot open or skip a gate. `@Public()` and `@RequireFlag()` on a resolver work as on a controller.

## Count this

```ts
@RequireFlag('tickets-create')
@Meter('tickets.created')
@Post('tickets')
create() { … }
```

Once the handler succeeds, Bridge counts one for the caller's workspace. Counts are sent in batches every few seconds and resent with the same ids, so nothing is counted twice. A limit on a count is a flag rule (`tickets-create` off once the plan's number is reached): the code only counts. `BridgeService.count(actor, metric, n)` counts by hand.

Usage waits in memory until it is sent. To keep it through a crash or a restart, give the module a store: `usageStore: fileUsageQueue({ dir: '/var/lib/my-app/bridge-usage' })` from `@nebulr-group/bridge-auth-core/server/node`, or one of your own with `load`, `add` and `remove`. Each report keeps its id, so one that went out just before the crash and goes out again counts once; one that has waited longer than `maxQueuedAgeMs` (30 days by default, at most 34) is dropped and logged, as Bridge keeps ids for 35 days. One process owns one directory. On a platform whose disk does not outlive the process, use a store that writes to something that does. Needs the `@nebulr-group/bridge-auth-core` alpha that follows 1.0.0-alpha.11.

A flag gate that is off because the plan is why (a plan feature the workspace lacks, or a limit that is used up) answers 402 `FEATURE_NOT_IN_PLAN` with an RFC 9457 problem body (`urn:bridge:problem:entitlement-missing` or `urn:bridge:problem:limit-reached`), never 403; any other reason stays 403 `FEATURE_OFF`.

**Writes in a workspace that cannot write.** The guard refuses a signed-in person's write (any method but `GET`, `HEAD` and `OPTIONS`; for GraphQL, a mutation) while their workspace is suspended or scheduled for deletion (403, `urn:bridge:problem:workspace-not-active`) or locked for payment (402 `BILLING_GATE_ENGAGED`, as in 0.9, with the problem `urn:bridge:problem:billing-locked` beside it), and with 503 and `Retry-After` while Bridge cannot tell. The body is the problem. Reads are never refused for these reasons, a `@Public()` route is not affected, and keys are unchanged. Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.11 or later.

## Plan limits

```ts
@Post('tickets')
@RequireQuota('tickets', { current: (t, self: TicketsController) => self.tickets.countFor(t.id) })
create() { … }

@Delete('tickets/:id')
@SyncQuota('tickets', { current: (t, self: TicketsController) => self.tickets.countFor(t.id) })
remove() { … }

@Post('reports/export')
@RequireQuota('exports')
export() { … }
```

`@RequireQuota` holds one unit of the plan's limit before the handler runs, counts it when the handler answers 2xx and gives it back when it fails, so two requests never get the last unit. At the limit the answer is `402 QUOTA_EXCEEDED` (`metric`, `used`, `limit`, `fix`); a workspace locked for payment gets `402 BILLING_GATE_ENGAGED`; if the limit cannot be checked, `503 QUOTA_UNAVAILABLE`, whose `reason` and message say why and how to fix it (`missing_privilege`: the app key lacks `billing.usage:write`; `key_refused`: the key is expired, revoked or unknown; `unreachable`: Bridge did not answer; `refused`, `misconfigured`). With `current` (a gauge: tickets, projects) the gauge is set to your count after a 2xx; without it (a counter: exports, calls) the held unit is the count, and every request holds its own. `@SyncQuota` sets a gauge after a delete. A `metered` limit never refuses; the overage is billed. Needs `appKey`.

`BridgeQuotaService` does the same as plain calls: `hold`, `check`, `assertQuota`, `record`, `sync`.

A plan feature (a yes/no the plan sells) is a flag like every other gate: rule it `bridge:billing.entitlement.<key> eq true` and put `@RequireFlag` on the handler; a workspace without it gets `402 FEATURE_NOT_IN_PLAN`.

### Exceptions: a direct plan-feature check

Only when the developer explicitly asks for no flag: `@RequireEntitlement('analytics')` on a handler or controller (or `BridgeQuotaService.assertEntitlement(req, key)`) refuses with `403 ENTITLEMENT_REQUIRED` unless the plan includes the feature. It asks the flag `bridge:billing.entitlement.<key>`, so it never reads the plan itself.

## A scheduled job: one workspace, no request

A job or an admin task that serves many workspaces has no request to read from. `BridgeService` reads one workspace's flags and limits with the app key:

```ts
@Injectable()
export class NightlyExports {
  constructor(private readonly bridge: BridgeService) {}

  @Cron('0 2 * * *')
  async run() {
    for (const workspaceId of await this.workspaces.ids()) {
      const flags = await this.bridge.flags.forWorkspace(workspaceId);
      if (!flags.enabled('export-csv')) continue;
      const seats = await this.bridge.quota('seats', { workspace: workspaceId });
      if (seats !== null && seats.used >= seats.limit) await this.remindToUpgrade(workspaceId);
    }
  }
}
```

The results are the app key's: rules on the workspace's plan and on the key's privileges apply, and rules on a person (a role, a user, an email, a percentage by user) never match. Bridge decides which workspaces the key reaches; a workspace of another app is refused, and the refusal is thrown. While Bridge cannot answer, every flag gives its fallback and `quota` throws. Each answer is kept per workspace for 30 seconds (`workspaceReadsTtlMs` in `BridgeModule.forRoot`; 0 asks every time), so a change in the dashboard shows after that at the latest. Needs `appKey`.

## Management client

`BridgeManagementService` calls Bridge's API with your app key:

```ts
constructor(private readonly management: BridgeManagementService) {}

await this.management.workspaces.create({ name: 'Acme' });
const ws = this.management.workspace(workspaceId);
await ws.members.list();
await ws.invites.send({ email: 'ana@acme.test', role: 'MEMBER' });
await ws.billing.get();
await ws.setSubscription({ plan: 'pro' });
await this.management.plans.list();
```

Some things only a person may do, with their own privileges: their keys, and their workspace's keys. Call those as the person calling your API:

```ts
const caller = this.management.forCaller(request);
await caller.keys.create({ name: 'My laptop' });
await caller.workspaceKeys.create({ name: 'CI', privileges: ['reports:read'] });
```

A workspace key acts for its own workspace: `this.management.withKey(workspaceKey).workspace.members.list()`.

A refusal throws a `BridgeError` with `kind` (`forbidden`, `not-found`, `conflict`, `rate-limited`, …), `status` and `code`. A call Bridge does not answer within 10 seconds fails with `kind: 'network'`; `managementTimeoutMs` in the module's settings changes that. `management.request(method, area, path, options)` reaches a route the client has no method for yet.

## Webhooks

```ts
// main.ts: webhook signatures are checked over the body exactly as it arrived
const app = await NestFactory.create(AppModule, { rawBody: true });

// a controller
@BridgeWebhook()
@Post('webhooks/bridge')
receive(@WebhookEvent() event: BridgeWebhookEvent) {
  // event.id is the same across retries: handle each id once
}
```

`Bridge-Signature: t=<seconds>,v1=<hex HMAC-SHA256>` is checked against your secrets, and must be at most 5 minutes old. When you rotate the secret, Bridge signs with both for 24 hours: set `BRIDGE_WEBHOOK_SECRETS=new,old`, then drop the old one. Outside NestJS, `verifyWebhook({ body, headers, secrets })` does the same.

## Upgrading from 0.x

1.0 works with the new Bridge only, and takes the issuer instead of an app id and an API address.

| 0.x | 1.0 |
|---|---|
| `BridgeModule.forRoot({ appId, apiBaseUrl })`, `BRIDGE_APP_ID` | `BridgeModule.forRoot({ issuer })`, `BRIDGE_ISSUER` |
| `@CurrentUser()`, `@CurrentTenant()`, `BridgeUser`, `BridgeTenant` | `@CurrentActor()` (`personId`, `workspaceId`, …) |
| `@RequirePrivilege()`, `tokenPrivilege` in a rule | A flag whose rule names the privilege, with `@RequireFlag` |
| `@RequireFeatureFlag(...)` | Unchanged; `@RequireFlag` is the same decorator |
| `RouteRule.privilege` (now `public: true`, or no `public`), `guard.global`, `guard.defaultAccess`, `@Public()`, `@AcceptAuth()` | Unchanged for a person's request. A key is refused on a route with no flag gate unless the route is open (`@Public()`) |
| A rule's `graphqlOperation` | `graphqlField: 'Query.field'`, or a decorator on the resolver. The module refuses to start with `graphqlOperation` |
| A rule's `path` (now `match`) matched against the URL | Matched against the declared route: write it as declared (`/users/*` or `/users/:id`), not as a concrete URL |
| `@RequireQuota`, `@SyncQuota`, `@RequireEntitlement`, `BridgeQuotaService` | Unchanged. `current` gets `{ id, userId, actor, request }` (no `scope`), and `@RequireEntitlement` asks the flag `bridge:billing.entitlement.<key>` |
| `FeatureForbiddenException` with `FEATURE_NOT_PERMITTED` | `FEATURE_OFF` (402 `FEATURE_NOT_IN_PLAN` is unchanged) |
| `JwksService`, `TokenVerificationError`, `ApiTokenClaims` | `BridgeService.verify(request)`, `BridgeError` |
| `BridgeService.fromJwt(jwt)`, `TenantScope` | `BridgeService` for the caller; `BridgeManagementService` for workspaces, members, billing |
| `BridgeHttpService` | `BridgeManagementService` |
| `@nebulr-group/bridge-nestjs/flags`, `BridgeFlagsModule`, `BridgeFlagsService` | `@RequireFlag`, `@Flag`, `@Flags`, `BridgeService.flags.forRequest()`. For a caller who is not signed in: public flags, on `@Public()` routes and with `BridgeService.flags.forVisitor()`. Flags are evaluated by Bridge, not in your process |

## Licence

MIT
