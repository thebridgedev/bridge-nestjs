import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import type {
  Actor,
  BridgeServer,
  FlagSet,
  Hint,
  QuotaSnapshot,
  RequestLike,
  VerifyOptions,
} from '@nebulr-group/bridge-auth-core/server';
import type { AuthType } from './decorators/accept-auth.decorator';
import { deprecated } from './deprecated';
import { workspaceInHeaders } from './flags/key-workspace';
import { requireCaller } from './guards/require-caller';
import { BRIDGE_DEFAULTS, BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleOptions, type FeatureFlagRequirement } from './options';
import { bridgeStateOf, setBridgeState, type HttpRequestLike } from './request-context';

type Hints = Readonly<Record<string, Hint>>;

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** What `BridgeService.require` asks of the caller: the same keys as a route rule (naming table D1, D3). */
export interface RequireOptions {
  /** Which credential counts: `jwt` (a person's or job's token), `api_token` (a key) or `any` (the default; the token decides when both come). */
  readonly accept?: AuthType;
  /** The flag (or `{ all }` / `{ any }` of flags) that must be on for the caller, as `@RequireFlag`. It is what lets a key in. */
  readonly featureFlag?: FeatureFlagRequirement;
  /** Open to callers with no credential and to keys with no flag gate, as `@Public()`: answers null instead of 401. A credential that comes is still checked. */
  readonly public?: boolean;
  /** Check against the tighter revocation-list limit. @default true for POST, PUT, PATCH and DELETE (`guard.strictWrites`) */
  readonly strict?: boolean;
  /** The request's method, when the request object carries none. */
  readonly method?: string;
}

/**
 * `BridgeService.flags`: the server's flag reads, named as auth-core's
 * `server.flags` (naming table D2).
 */
export interface BridgeFlagReads {
  /** @deprecated Use `flags.forRequest(request, hints)`: the same results. Still works. */
  (request: RequestLike, hints?: Hints): Promise<FlagSet>;
  /**
   * The caller's flag results, worked out by Bridge for the person or key
   * whose credential came with the request. A request nobody signed in to
   * (a public route) gets what Bridge shows any visitor: the flags marked
   * public, and every other flag gives its fallback. Read once per request
   * when the guard ran.
   */
  forRequest(request: RequestLike, hints?: Hints): Promise<FlagSet>;
  /**
   * The flag results Bridge gives a visitor, asked with no credential. For
   * code with no request, or a route the guard does not cover. Signed-out
   * visitors see only flags with no rule; any rule waits for sign-in. A flag
   * with a rule is absent, so it gives its fallback.
   * `hints` is deprecated: Bridge ignores hints for a visitor, so they change
   * no answer.
   */
  forVisitor(hints?: Hints): Promise<FlagSet>;
  /**
   * One workspace's flag results, for code with no request in hand: a
   * scheduled job or an admin task that serves many workspaces. Read with
   * the app key and `Bridge-Workspace`, so the results are the key's: rules
   * on the workspace's plan and the key's privileges apply, rules on a person
   * never match. Bridge's refusal (a workspace of another app) is thrown;
   * while Bridge cannot answer, every flag gives its fallback. Kept for
   * `workspaceReadsTtlMs` (30 s by default). Needs the app key.
   */
  forWorkspace(workspaceId: string, hints?: Hints): Promise<FlagSet>;
}

/**
 * The Bridge on the app's server: check a request's credential, read the
 * caller's flag results and count usage. The guard and decorators use it;
 * inject it where a decorator does not fit.
 */
@Injectable()
export class BridgeService implements OnModuleDestroy {
  /** Resolves once the issuer's metadata is read and token checks are set up. */
  get ready(): Promise<void> {
    return this.server.ready;
  }

  /**
   * Checks the request's credential (`Authorization: Bearer`, or
   * `x-api-key`) and returns its Actor. Throws a `BridgeError`: 401, or 503
   * while Bridge cannot be checked (never a yes).
   */
  verify(request: RequestLike, options: VerifyOptions = {}): Promise<Actor> {
    return this.server.verify(request, options);
  }

  /** As `verify`, as a result instead of a throw. */
  check(request: RequestLike, options: VerifyOptions = {}) {
    return this.server.check(request, options);
  }

  /**
   * The one server sign-in check (naming table D3): the caller, or the refusal, decided exactly as `BridgeAuthGuard`
   * decides a route (the backend credentials reference, TBP-412). For code the guard does not cover, or a check
   * inside a handler. Throws the refusal as an HttpException, which Nest answers as it is: 401 without a credential
   * or with one that does not check out, 403 `KEY_ROUTE_NOT_OPEN` for a key with no `featureFlag` and no `public`,
   * 403/402 with the feature-refusal body when the flag is off, 402/403 for a write in a workspace that is locked
   * or not active, and 503 while Bridge cannot be checked (never a yes).
   *
   * ```ts
   * const caller = await this.bridge.require(request, { featureFlag: 'reports' });
   * ```
   *
   * Resolves with null only for `public: true` and no credential that checks out.
   */
  async require(request: RequestLike, options: RequireOptions & { readonly public: true }): Promise<Actor | null>;
  async require(request: RequestLike, options?: RequireOptions): Promise<Actor>;
  async require(request: RequestLike, options: RequireOptions = {}): Promise<Actor | null> {
    const http = request as HttpRequestLike & { res?: { setHeader?: (name: string, value: string) => void } };
    const method = (options.method ?? http.method ?? 'GET').toUpperCase();
    const strict = options.strict ?? ((this.options.guard?.strictWrites ?? BRIDGE_DEFAULTS.strictWrites) && WRITES.has(method));
    const { actor, flags } = await requireCaller(
      this.server,
      this.options,
      { ...http, headers: (http.headers ?? {}) as HttpRequestLike['headers'] },
      { accepted: options.accept ?? 'any', open: options.public === true, strict, method, ...(options.featureFlag === undefined ? {} : { featureFlag: options.featureFlag }) },
      {
        // Express keeps the response on the request; elsewhere the refusal goes without its header.
        setHeader: (name, value) => http.res?.setHeader?.(name, value),
        log: (message, details) => {
          if (this.options.debug) this.logger.debug(details === undefined ? message : `${message} ${JSON.stringify(details)}`);
        },
      },
    );
    // Where the guard did not run, `@CurrentActor()` and the flag reads see what was decided here.
    if (bridgeStateOf(request) === undefined) setBridgeState(request, { actor, flags });
    return actor;
  }

  /** The Actor the guard verified for this request, or null. */
  actorOf(request: object): Actor | null {
    return bridgeStateOf(request)?.actor ?? null;
  }

  /**
   * Flag results, read as auth-core's server reads them (naming table D2):
   * `flags.forRequest(request)` for the caller, `flags.forVisitor()` for
   * anyone, `flags.forWorkspace(id)` for one workspace with no request.
   * Calling `flags(request)` itself still works as `flags.forRequest(request)`
   * but is deprecated.
   */
  readonly flags: BridgeFlagReads;

  private readonly logger = new Logger('Bridge');

  constructor(
    @Inject(BRIDGE_SERVER) private readonly server: BridgeServer,
    @Optional() @Inject(BRIDGE_OPTIONS) private readonly options: Partial<BridgeModuleOptions> = {},
  ) {
    const reads = {
      forRequest: (request: RequestLike, hints: Readonly<Record<string, Hint>> = {}) => this.forRequest(request, hints),
      forVisitor: (hints: Readonly<Record<string, Hint>> = {}) => this.server.flags.forVisitor(hints),
      forWorkspace: (workspaceId: string, hints: Readonly<Record<string, Hint>> = {}) => this.server.flags.forWorkspace(workspaceId, hints),
    };
    const old = (request: RequestLike, hints: Readonly<Record<string, Hint>> = {}): Promise<FlagSet> => {
      deprecated('BridgeService.flags(request)', 'BridgeService.flags.forRequest(request)');
      return reads.forRequest(request, hints);
    };
    this.flags = Object.assign(old, reads);
  }

  private forRequest(request: RequestLike, hints: Readonly<Record<string, Hint>>): Promise<FlagSet> {
    const state = bridgeStateOf(request);
    if (state !== undefined && Object.keys(hints).length === 0) return state.flags();
    if (state !== undefined && state.actor === null) return this.server.flags.forVisitor(hints);
    // A key may name the workspace whose plan its results use; auth-core sends it with a key and never with a person's token.
    const workspace = workspaceInHeaders(request.headers as Record<string, string | readonly string[] | undefined>);
    return this.server.flags.forRequest(request, hints, workspace === undefined ? {} : { workspace });
  }

  /** @deprecated Use `flags.forVisitor(hints)`: the same results. Still works. */
  visitorFlags(hints: Readonly<Record<string, Hint>> = {}): Promise<FlagSet> {
    deprecated('BridgeService.visitorFlags()', 'BridgeService.flags.forVisitor()');
    return this.flags.forVisitor(hints);
  }

  /**
   * A metric's quota for a named workspace, with no caller (a scheduled job):
   * `{ used, limit, policy, … }`, or null when the plan sets no limit. Read
   * with the app key; throws when Bridge cannot answer. Kept for
   * `workspaceReadsTtlMs`. For a request's caller, use `BridgeQuotaService`.
   */
  quota(metric: string, options: { readonly workspace: string }): Promise<QuotaSnapshot | null> {
    return this.server.usage.quota(metric, options);
  }

  /** Whether a boolean flag is on for the caller. Off unless Bridge said on. */
  async enabled(request: RequestLike, key: string): Promise<boolean> {
    return (await this.flags.forRequest(request)).enabled(key);
  }

  /**
   * Counts usage of a metric for the caller's workspace ("count this"). Sent
   * in batches; a batch that fails is sent again with the same ids. Needs the
   * app key.
   */
  count(actor: Actor, metric: string, quantity = 1, options: { id?: string; workspace?: string } = {}): void {
    this.server.usage.count(actor, metric, quantity, options);
  }

  /** Sends what is counted now. */
  flush(): Promise<void> {
    return this.server.usage.flush();
  }

  /** How the revocation list is followed, for a health check. Null before setup. */
  status() {
    return this.server.status();
  }

  /** What the issuer published. Available once `ready` resolves. */
  metadata() {
    return this.server.metadata();
  }

  async onModuleDestroy(): Promise<void> {
    await this.server.close();
  }
}
