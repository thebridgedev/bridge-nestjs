# Changelog

## [Unreleased]

## [1.0.0-alpha.17] - 2026-12-23

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (unchanged). Docs only; every backend credentials row answers as before.

### Changed

- Docs only: signed-out visitors see only flags with no rule; any rule waits for sign-in. "Marked public" flags and `--public` are gone from the docs, and the `hints` argument of `flags.forVisitor` is marked deprecated in its doc comment (Bridge ignores hints for a visitor). No behaviour change.
- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.16] - 2026-12-23

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (unchanged). Docs only; every backend credentials row answers as before.

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.
- **Docs: choosing the app.** The packaged integration guide says to choose the app after `bridge auth login`: `bridge app list` and `bridge app use <id>`, or `bridge app create --name` for a new one.

## [1.0.0-alpha.15] - 2026-12-23

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (was 1.0.0-alpha.39) (TBP-1367). Every backend credentials row (31, `test/conformance/backend-credentials.ts`, unchanged) answers as before.

### Added

- **The Actor carries the caller's role and privileges (from auth-core 1.0.0-alpha.40, TBP-1367).** `@CurrentActor()`, `BridgeService.actorOf(request)` and `BridgeService.require` give `role` (`string | null`) and `privileges` (`readonly string[]`), read from the verified credential: a person's from their token; a job's privileges from its token; a key's as Bridge answered when it checked the key; a job and every key have no role (null). The `Actor` type this package exports is auth-core's, where they are optional, like `email`, so an `Actor` built by hand (a test fake) needs none; auth-core always sets them. They are for display and the app's own choices: every gate is best made a feature flag, and they change at the next token renewal (minutes), not at once. The docs and the package's assistant prompts now use the owner's wording for gates. Additive: nothing existing changes.

## [1.0.0-alpha.14] - 2026-12-21

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (was 1.0.0-alpha.36) (TBP-1360). Every backend credentials row (31, `test/conformance/backend-credentials.ts`, unchanged) answers as before. auth-core's other changes since alpha.36 (the server sign-in session, alpha.37; `signInMismatch` for front ends, alpha.38; the session's clear answer when Bridge refuses a sign-in, alpha.39) are not used here: `BridgeModule` turns no session on.

### Added

- **The Actor carries the person's email (from auth-core 1.0.0-alpha.37).** `@CurrentActor()`, `BridgeService.actorOf(request)` and `BridgeService.require` give `email`, read from the verified token: the person's email, or null when the token names none (an API key, a job). The `Actor` type this package re-exports from auth-core gains it as optional (`email?: string | null`), so an `Actor` built by hand (a test fake) needs none; read a missing one as null. Identity stays the token's: the Actor still has no role, privileges or plan. The README's and the integration prompt's Actor field lists now show it.

## [1.0.0-alpha.13] - 2026-12-11

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.36 (was 1.0.0-alpha.35).

### Fixed

- **A workspace key keeps working after its workspace or the app changes plan (TBP-1321, from auth-core).** After a plan change, the guard and `BridgeService.require` refused that workspace's keys for good with `401 revoked` ("Access to the workspace changed; a new credential is needed."), while Bridge accepted the same key. auth-core 1.0.0-alpha.36 no longer applies billing cutoffs to a key Bridge checks live. A revoked key, a personal key whose maker lost access, and every key of a suspended or deleted workspace are still refused; a person's token is still refused after a plan change until it is renewed. No change in this package's code or in the 31 backend-credentials rows.

## [1.0.0-alpha.12] - 2026-12-11

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.35 (was 1.0.0-alpha.34).

### Fixed

- **A GET rule covers HEAD (TBP-1288, security).** The router runs a GET handler for a HEAD request too, but a route rule's `method` was compared exactly, so a rule such as `{ match: '/reports', method: 'GET', featureFlag: 'reports' }` did not match a HEAD request: the handler ran without the rule's flag gate (and, with `defaultAccess: 'public'`, without a credential). The answer had no body, but the handler's work was done. A `GET` rule now covers `HEAD` as well; a `HEAD` rule still covers only `HEAD`, and a rule's method ignores case and blanks. A `public: true` GET rule opens HEAD too, which runs the same handler. Rules without `method`, decorators (`@RequireFlag`, `@Public()`) and path matching are unchanged; tests cover case, trailing and repeated slashes and escapes with GET and HEAD.

### Changed

- **The module refuses to start without the app key (TBP-1288).** Since auth-core 1.0.0-alpha.34 every token check needs the app key (Bridge serves the app's revocation list to its own key only), so a module started without one answered every request with a credential `401` (`misconfigured`). Now `BridgeModule.forRoot` and `forRootAsync` throw when the app starts and `appKey` (or `BRIDGE_APP_KEY`) is missing or blank, with a message that says how to pass it. Building (`nest build`) is not affected; only starting the app. As bridge-svelte 1.0.0-alpha.43 does. The boot test from the packed package now passes a key and checks that the app refuses to start without one.
- **The management client names its packages (TBP-1288).** `BridgeManagementService` (and `createBridgeManagement` from this package) now sends `Bridge-Client: bridge-nestjs/<version> auth-core/<version>` on every call to Bridge's origin, with the app key, a workspace key or the person's token, through auth-core's `bridgeClientFetch`. Never to another origin. Information only.

## [1.0.0-alpha.11] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.34 (was 1.0.0-alpha.25).

### Changed

- **Package versions come with each request (TBP-1257).** auth-core names `bridge-nestjs` (then auth-core) in the `Bridge-Client` header on every request to Bridge with the app key; Bridge removed the separate packages report, and the test issuer no longer lists it. Takes effect with auth-core 1.0.0-alpha.34, which this release depends on.
- **The guard needs `appKey`** once on that auth-core: Bridge serves an app's revocation list to its own key only, so without the key every token is refused (`misconfigured`). The README says so.

## [1.0.0-alpha.10] - 2026-12-08

### Added

- **`BridgeService.require(request, options)`, the one server sign-in check (naming table D3).** The guard's own decision, as a call: `accept` (`jwt`, `api_token`, `any`), `featureFlag` and `public`, the keys of a route rule, plus `strict`. Returns the caller (null only with `public: true` and no credential that checks out) or throws the refusal the guard answers. The guard now makes its decision through the same code; nothing it answers changed. Type `RequireOptions`.
- **`@AcceptAuth('any')`**, the naming table's word for either credential; `'both'` still works the same.
- **The backend credentials reference is complete (TBP-412):** 31 rows in `test/conformance/backend-credentials.ts`, met by the guard and by `require`, for every backend port to run.

## [1.0.0-alpha.9] - 2026-12-08

Still on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.25.

### Fixed

- **No test files in the package.** alpha.8 shipped `dist/docs-currency.spec.js`; spec files now stay out of `dist`.
- **Tested on NestJS 10, 11 and 12 (TBP-1188).** The unit suite runs on each supported major, in CI's version matrix too. Nothing in the package changed for it.

### Changed

- **A limit that could not be checked says why (TBP-1207).** `@RequireQuota` and `BridgeQuotaService` still refuse with `503 QUOTA_UNAVAILABLE` whatever the cause, and nothing goes through uncounted. The body now has a `reason` (`missing_privilege`, `key_refused`, `refused`, `unreachable` or `misconfigured`) and a message that says what to fix, such as "Bridge refused to count 'qr.codes': the app key lacks billing.usage:write. Create a key with that privilege (bridge key create --name <name> --privilege billing.usage:write, or on the dashboard's Keys page) and use it as the app key." The log line says the same, with what Bridge said. Nothing that was in the body is gone; Bridge's own words and other errors stay in the log only.

## [1.0.0-alpha.8] - 2026-12-07

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.25, which it installs. Catches up with auth-core 1.0.0-alpha.19 to alpha.25, and takes the names the naming table settled (TBP-840, owner 7 Dec 2026). Nothing breaks: every old name still works the same and logs once that it is deprecated; it goes in the next major version.

### Added

- **One workspace's flags and limits, with no request (TBP-339).** For a scheduled job or an admin task: `BridgeService.flags.forWorkspace(workspaceId, hints?)` and `BridgeService.quota(metric, { workspace })`, read with the app key. Rules on a person never match; Bridge's refusal is thrown; while Bridge cannot answer every flag gives its fallback and `quota` throws. Kept per workspace for `workspaceReadsTtlMs` (30 seconds).
- **The backend shows in the app's command center.** With the app key, the module tells Bridge once at start that this backend runs bridge-nestjs and which version, so the command center lists it without anyone signing in (auth-core, which comes with it, is not listed beside it). (TBP-1048) Nothing waits for it; a failure is logged with `debug` and never stops the start.
- **The server's flag reads are named as auth-core's (naming table D2).** `BridgeService.flags` now holds `forRequest(request, hints?)`, `forVisitor(hints?)` and `forWorkspace(workspaceId, hints?)`, as `createBridgeServer(...).flags` does. Type `BridgeFlagReads`.
- **Route rules take bridge-svelte's keys (naming table D1).** `match` names the route (as `path` did) and `public: true` opens it to everyone (as `privilege: 'ANONYMOUS'` did); a rule without `public` needs a valid credential (as `'AUTHENTICATED'`). `method` and `graphqlField` stay an API's own. A rule whose old and new keys disagree stops the start with an error.
- **"workspace", never "tenant" (naming table D5).** `QuotaWorkspace` is the type a `current` count gets; `BridgeQuotaService.workspaceIdFor(req)` gives the caller's workspace id.

### Deprecated

Each still works exactly as before and logs one warning per process naming the new name; all go in the next major version.

- `BridgeService.flags(request, hints?)` called as a function: use `flags.forRequest(request, hints?)`.
- `BridgeService.visitorFlags(hints?)`: use `flags.forVisitor(hints?)`.
- A route rule's `path`: use `match`. A route rule's `privilege` and the type `RoutePrivilege`: use `public: true` for `'ANONYMOUS'`, or no `public` for `'AUTHENTICATED'`.
- The type `QuotaTenant`: use `QuotaWorkspace`. `BridgeQuotaService.tenantIdFor(req)`: use `workspaceIdFor(req)`.

### Changed

- **On auth-core 1.0.0-alpha.25.** What comes with it for a backend: the revocation list is fetched every 5 seconds while tokens are being checked and once a minute while none are (was every 2 seconds, always), so an idle server asks Bridge 4 times a minute instead of 120, and a check still never answers from a copy more than 10 seconds old (TBP-1025); every call to Bridge for flags and usage gives up after 10 seconds, so a person's write answers 503 in time instead of hanging while Bridge does not answer (TBP-1041; a new row of the backend credentials reference, TBP-412, and a test against the real auth-core); auth-core is no longer listed beside bridge-nestjs in the command center (TBP-1047).
- **The option docs give auth-core's defaults.** `revocationIntervalMs` is 5000 (it said 2000) and `strictLagMs` 90000 (it said 30000); the values themselves come from auth-core and did not change in this release apart from the interval above.

## [1.0.0-alpha.7] - 2026-11-30

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.18 (a hold's `confirm({ level })`); it does not build on an older one.

### Fixed

- **`@RequireQuota` with `current` holds in a burst.** Requests close together could all get the last unit of a gauge limit: the unit was let go at the confirm while the new count waited in the batch, so the next request saw the old level. The count is now taken after the handler and sent with the confirm, and Bridge sets the level in the same step that lets the hold go; exactly the plan's number of requests succeed and the rest get `402 QUOTA_EXCEEDED`. With a Bridge that does not take a level yet, the confirm is sent as before and the level reported from the batch. A counter (`@RequireQuota` without `current`) was already counted at the confirm; its burst is now tested too.
- **After a delete, a gauge never reads lower than what exists.** `@SyncQuota` (and `BridgeQuotaService.record` / `sync` with `current`) take the time before counting and send it with the level, so a delete whose count was read before another request's create, and reported after it, no longer replaces the create's newer level; before, for a moment the limit read one too low and two creates at once could both get in.

## [1.0.0-alpha.6] - 2026-11-30

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.17.

### Changed

- **On auth-core 1.0.0-alpha.17.** The plugin now installs the auth-core alpha that carries the sign-in methods, login security, login polish and profile work (M42, M43, M45, TBP-835). Docs follow the 1.0 command tree and privilege names; no change to the plugin's own API.

## [1.0.0-alpha.5] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.14.

### Added

- **A key can name the workspace whose plan its flag results use.** A request with an app key and a `Bridge-Workspace` header (or `x-tenant-id`, as the 0.x versions took it) gets the flag results of that workspace, in the guard and in `BridgeService.flags`. Only a valid workspace id is passed on; a key that names none, or an invalid one, gets its own results as before. A person's request is not affected.
- **Flags on a public route.** A route nobody signed in to (`@Public()`) now reads flags: Bridge answers as it does for any visitor, with the flags you marked public and no others, so `@RequireFlag`, `@Flag` and `@Flags` work there and a flag that is not public gives `403 FEATURE_OFF` or its fallback. Nothing is sent with the question, so the app key never speaks for a stranger; a credential that does not check out on a public route is treated the same. `BridgeService.visitorFlags(hints)` gives the same results to code with no request (hints are facts your server knows, never what the caller sent), and `BridgeService.flags(request, hints)` does the same for an unauthenticated request. Before, such a route got an empty set and every gate refused. Needs the `@nebulr-group/bridge-auth-core` alpha that follows 1.0.0-alpha.11.
- **Usage that survives a crash or a restart.** The module takes `usageStore` (and `maxQueuedReports`, `maxQueuedAgeMs`), passed to auth-core: `fileUsageQueue({ dir })` from `@nebulr-group/bridge-auth-core/server/node` keeps counted usage in a journal on disk, as 0.x did, or give a store of your own with `load`, `add` and `remove`. At start what waited is sent with the ids it was counted with, so a report sent just before the crash and sent again counts once. Needs the `@nebulr-group/bridge-auth-core` alpha that follows 1.0.0-alpha.11.

## [1.0.0-alpha.4] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.13, which evaluates flags for keys.

### Changed (breaking)

- **A key is refused on a route no flag gates.** A request with `x-api-key` used to reach any route the guard did not gate with a flag. Now it is refused with `403` (`code: "KEY_ROUTE_NOT_OPEN"`) unless the route is open. If your server is called with keys on routes that carry no `@RequireFlag` (and no rule with a `featureFlag`), those calls now get 403. Two ways to fix a route: gate it with `@RequireFlag('<flag>')`, and put the key's privilege in the flag's rule in Bridge; or, if the route should take anyone, open it on purpose with `@Public()` (or an `ANONYMOUS` rule, or `guard.defaultAccess: 'public'`). A person's request is not affected on any route. Routes that only carry `@RequireQuota` or `@RequireEntitlement` count as having no flag gate.

### Added

- **Keys pass flag gates by their privileges.** The guard asks Bridge for the flags of the key that made the request, as it does for a person. A key whose privileges match the flag's rule passes `@RequireFlag`; any other key gets `403 FEATURE_OFF`. In 1.0.0-alpha.1 to alpha.3 a call with a key got every flag's fallback. Needs the `@nebulr-group/bridge-auth-core` alpha that sends the key when it evaluates flags (the alpha that follows 1.0.0-alpha.11); with an older one a key still gets every flag's fallback, so a gated route refuses it.

## [1.0.0-alpha.3] - 2026-11-18

### Changed

- Uses `@nebulr-group/bridge-auth-core` 1.0.0-alpha.11 (pinned), which carries the workspace write gate and plan limits below.
- **A person's write in a workspace that is not active or is locked for payment is refused.** The guard hands the request method to auth-core, which refuses the write: 403 for a suspended or deletion-scheduled workspace, 402 for one locked for payment, 503 (with `Retry-After`) while Bridge cannot tell. The body is the problem (`urn:bridge:problem:workspace-not-active`, `urn:bridge:problem:unavailable`), never a 500. A workspace locked for payment is answered with 0.9's body, `402 { code: "BILLING_GATE_ENGAGED", reason: "billing_locked", billing, fix }`, with the problem `urn:bridge:problem:billing-locked` beside it, on every route: plain, `@RequireFlag` or `@RequireQuota`. A GraphQL query is a read; only a mutation is a write. Reads and `@Public()` routes are not affected. Needs the `@nebulr-group/bridge-auth-core` alpha that follows 1.0.0-alpha.10; with an older one the guard behaves as before.
- **A flag gate that is off because of the plan answers 402.** `@RequireFlag` answers 402 `FEATURE_NOT_IN_PLAN` when the flag's metadata says the plan is why (`why: "plan"`), with or without a plan feature named. The body is now also a problem (`type`, `title`, `status`, `detail`), `urn:bridge:problem:entitlement-missing` with `entitlement`, or `urn:bridge:problem:limit-reached` with `metric`, `limit` and `used` when Bridge says them. Every other reason stays 403 `FEATURE_OFF`.
- **The flag results read for the workspace check are reused** by the route's flag gate, so a write asks Bridge for flags once.

### Added

- **Plan limits, as in 0.x: `@RequireQuota`, `@SyncQuota`, `@RequireEntitlement` and `BridgeQuotaService`.** Same names, options and bodies: 402 `QUOTA_EXCEEDED` (`metric`, `used`, `limit`, `fix`), 403 `ENTITLEMENT_REQUIRED`, 503 `QUOTA_UNAVAILABLE`, and `BILLING_GATE_ENGAGED` for a workspace locked for payment. `@RequireQuota` now holds one unit before the handler runs, confirms it after a 2xx and gives it back on an error or a 4xx/5xx, so two requests never get the last unit; with `current` it also sets the gauge. `@SyncQuota` sets a gauge. `@RequireEntitlement` asks the flag `bridge:billing.entitlement.<key>`, never the plan. A confirm that does not land (the handler outlasted its 120-second hold, or Bridge did not answer after three tries) never fails the response: the unit is counted from a usage report instead, once. Needs the `@nebulr-group/bridge-auth-core` alpha that adds `usage.hold`, `usage.set` and `usage.quota` (after 1.0.0-alpha.10). Differences from 0.x: the `Idempotency-Key` header is no longer used to count. In 0.9 two requests with the same key counted once; now every request holds and counts its own unit, made on your server, so a retried request that succeeds counts again (a client header can no longer make requests share a unit). `BridgeQuotaService.hold` takes no `idempotencyKey`; `record` still does; a gauge's limit is compared with Bridge's stored level, and your count sets it after a 2xx; `current` gets `{ id, userId, actor, request }` instead of a `TenantScope`; the dev-only `X-Bridge-Usage-Counted` header (`USAGE_COUNTED_HEADER`) is still sent outside production, and also names a gauge checked without `current`; the one-time `@RequireEntitlement` log note is gone; a key that acts in a workspace is counted too, where 0.x answered 401.

## [1.0.0-alpha.2] - 2026-11-12

### Added

- **Flags in the management client.** `management.flags` lists, reads, makes, changes, deletes, kills, restores, schedules, exports and imports the app's flags with your app key.
- **Change a flag on the revision you read.** `flags.getWithETag(key)` gives the flag and its ETag; `update` requires `ifMatch` (Bridge refuses a flag change that names no revision), and `delete` and `schedules.create` take it, sent as `If-Match`. A change made on an out-of-date revision throws `BridgeConflictError` (a `BridgeError` of kind `conflict`). `management.request` takes `ifMatch` too.
- **A missing revision is `invalid`.** Bridge's `428` (a change that must name the revision it is made on) is now `kind: 'invalid'`; it was `unavailable`.

## [1.0.0-alpha.1] - 2026-11-12

The first alpha for the new Bridge. It checks tokens with the same verifier as `@nebulr-group/bridge-auth-core` 1.0 and works with the new Bridge only.

### Added

- **Access taken away within seconds.** The guard follows your app's revocation list, so a session that ended, a removed member or a revoked key is refused within seconds instead of when the token expires. Writes are checked against a list at most 30 seconds behind; `@Strict()` does the same for a sensitive read. While Bridge cannot be checked the guard answers 503, never yes.
- **Keys.** `x-api-key` takes personal, service account and app keys; the key becomes the caller.
- **`@CurrentActor()`.** The verified caller: who it is, the workspace, the app, the session and the workspace's standing.
- **`@Flag(key, fallback)` and `@Flags()`.** A flag's value, or the whole set, worked out by Bridge for the caller.
- **`@Meter(metric)`.** Counts usage for the caller's workspace once the handler succeeds, in batches that are never counted twice.
- **Management client.** `BridgeManagementService`: workspaces, members, invites, plans and each workspace's billing with your app key or a workspace key; the calling person's keys and their workspace's keys with their own token.
- **Webhooks.** `@BridgeWebhook()` and `verifyWebhook()` check Bridge's webhook signature, with two secrets during a rotation's 24-hour overlap.
- **Management calls time out.** A call Bridge does not answer within 10 seconds fails with `kind: 'network'`; set `managementTimeoutMs` (or `timeoutMs` for `createBridgeManagement`) to change it.

### Changed (breaking)

- **The issuer is the only address.** `forRoot({ issuer })` or `BRIDGE_ISSUER` replaces `appId`, `apiBaseUrl`, `introspectionUrl`, `apiTokenJwksUrl` and `userJwksUrl`.
- **`@CurrentUser()` and `@CurrentTenant()` are removed.** Use `@CurrentActor()`. The Actor carries no role, privileges or plan: gate with a flag.
- **`@RequirePrivilege()` and a rule's `tokenPrivilege` are removed.** Put the privilege in a flag's rule and use `@RequireFlag`.
- **Plan limits are flag rules.** `@RequireQuota`, `@SyncQuota`, `@RequireEntitlement` and `BridgeQuotaService` are removed. Gate with `@RequireFlag` and count with `@Meter`.
- **A flag that is off answers `403 FEATURE_OFF`** unless a plan feature keeps it off (`402 FEATURE_NOT_IN_PLAN`, unchanged). `FEATURE_NOT_PERMITTED` is no longer sent.
- **Flags come from Bridge for the caller.** The `/flags` entry point, `BridgeFlagsModule`, `BridgeFlagsService`, `BridgeContextInterceptor` and the auth-core flag re-exports are removed; a call with a key gets every flag's fallback.
- **`JwksService`, `FeatureFlagService`, `BridgeHttpService`, `BridgeConfigService`, `TenantScope` and `BridgeService.fromJwt()` are removed.** `BridgeService` checks and reads for the caller; `BridgeManagementService` calls Bridge's API.
- **`RequireFlag` and `RequireFeatureFlag` are the same decorator**, from the main entry point.
- **Node 20.19 or later.**
- **GraphQL rules name the resolver, not the operation.** A rule's `graphqlOperation` is removed: the client chooses an operation's name, so a rule on it could be opened or skipped by renaming the operation. Use `graphqlField: 'Query.field'` (or `Mutation.…`), checked for each field the document asks for, or `@Public()` / `@RequireFlag()` on the resolver. The module refuses to start with a `graphqlOperation` rule.
- **Path rules match the route, not the URL.** A rule's `path` is matched against the route the router picked, as you declared it, ignoring case and a trailing slash. A different case, a trailing or doubled slash or an escaped letter can no longer get a request past its rule. Write a rule for a parameter route as `/users/*` or `/users/:id`, not as a concrete URL.

Unchanged: `BridgeModule.forRoot()` / `forRootAsync()`, `BridgeAuthGuard`, `guard.global`, `guard.defaultAccess`, route rules' `privilege` and `featureFlag`, `@Public()`, `@AcceptAuth()`, `@RequireFeatureFlag()`, `FeatureNotInPlanException`, `FeatureForbiddenException`, `featureRefusalBody`, `BRIDGE_DEFAULTS`.

## [0.8.0] - 2026-09-30

### Added

- **Plan limits as one decorator.** `@RequireQuota` on the handler that creates something refuses the request once the workspace is at its plan limit, and records the usage after a successful response, so calls made straight to your API are held to the same limit as your UI. For things that can be deleted, pass your own count and add `@SyncQuota` to the delete handler; deleting one frees room again. A refused request answers 402 with the limit's name, the numbers and where to upgrade.
- **Seat limits.** A seat limit your app names is counted by Bridge from the workspace's members, pending invites included, so the same decorator on your own invite handler stops invites at the plan's limit.
- **Flag rules see role, privileges and plan.** Backend flag checks now know the person's role and privileges and the workspace's plan and plan features, with no wiring, so a rule gives the same answer on the backend as in the browser. A plan change reaches the backend without waiting for the person to sign in again.
- **A flag-gated endpoint says why it refused.** `@RequireFeatureFlag` answers 402 when the feature is not on the workspace's plan, and 403 when the person is not allowed or the feature is switched off, naming the reason.
- **Settings from the environment.** `BridgeModule.forRoot()` with no settings reads the app id and the Bridge address from the environment.
- **A hint for route rules that miss the global prefix.** When a route rule fails to match only because your app mounts its routes under a global prefix such as `/api`, the log says once which path to write, or to put `@Public()` on the handler.
- **Double-counting warning.** Outside production, an endpoint that counts usage names its limit, so the browser plugins can warn during development when the browser and the backend both count the same thing.

### Changed

- **Breaking: every gate is a feature flag.** `@RequireRole` and the route rules on role, privilege, plan and plan feature are removed. Gate the route with `@RequireFeatureFlag` and put the role, privilege or plan feature in the flag's rule.
- **Auth core comes with the plugin.** `@nebulr-group/bridge-auth-core` now installs as a dependency of this package; there is no second package to add.
- **Shorter guides.** The guides describe the few lines a backend needs, and one page explains how roles, plans, limits and flags fit together.

### Fixed

- **NestJS 12.** The package installs on NestJS 12 as well as 10 and 11. Previously a newly created NestJS project failed at the install step.
- **Documentation links.** Three pages in the published guides linked to addresses with no page behind them; they now resolve.
