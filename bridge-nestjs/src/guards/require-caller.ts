import { ForbiddenException, HttpException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { FlagSet, isBridgeError, type Actor, type BridgeError, type BridgeServer, type RequestLike } from '@nebulr-group/bridge-auth-core/server';
import type { AuthType } from '../decorators/accept-auth.decorator';
import { featureRefusal, featureRefusalBody, unmetFlag } from '../flags/feature-refusal';
import { workspaceNamedBy } from '../flags/key-workspace';
import { billingLockedFrom } from '../quota/billing-locked';
import { BRIDGE_DEFAULTS, type BridgeModuleOptions, type FeatureFlagRequirement } from '../options';
import type { HttpRequestLike } from '../request-context';

/** What auth-core's check answers: an Actor, or the refusal. `flags` are the results it read for a write. */
type CheckedRequest = { ok: true; actor: Actor; flags?: FlagSet } | { ok: false; error: BridgeError };

export const KEY_ROUTE_MESSAGE =
  'A key may call this route only when a flag gates it (@RequireFlag, or a rule\'s featureFlag) and the flag is on for the key, or when the route is open (@Public()).';

/** A person (or a job) arrives with a token of its own; every other kind of caller came with a key. */
export function isKeyActor(actor: Actor): boolean {
  return actor.kind !== 'person' && actor.kind !== 'job';
}

function header(request: HttpRequestLike, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** What one route asks of its caller: the guard reads it from decorators and rules, `BridgeService.require` from its options. */
export interface RouteNeeds {
  /** Which credential counts. `both` is the same as `any`. */
  readonly accepted: AuthType;
  /** Open to callers with no credential (and to keys with no flag gate). */
  readonly open: boolean;
  /** Check against the tighter revocation-list limit. */
  readonly strict: boolean;
  /** The method auth-core is told: a write by a person is refused in a workspace that is not active or is locked. */
  readonly method: string;
  readonly featureFlag?: FeatureFlagRequirement;
}

/** How a refusal reaches the response, and the debug log. */
export interface Answering {
  setHeader(name: string, value: string): void;
  log(message: string, details?: Record<string, unknown>): void;
}

export interface Decided {
  /** The verified caller, or null on an open route called without a credential that checks out. */
  readonly actor: Actor | null;
  /** The caller's flag results, read once. */
  readonly flags: () => Promise<FlagSet>;
}

/**
 * The one server sign-in check (naming table D3), shared by `BridgeAuthGuard` and `BridgeService.require`: checks the
 * accepted credential through auth-core, refuses a key on a route no flag gates unless the route is open, and gates
 * the route on its flag. Throws the refusal as an HttpException, with the bodies of the backend credentials reference
 * (TBP-412).
 */
export async function requireCaller(
  server: BridgeServer,
  options: Pick<BridgeModuleOptions, 'manageRoute'>,
  request: HttpRequestLike,
  needs: RouteNeeds,
  answering: Answering,
): Promise<Decided> {
  const credentials = credentialsFor(request, needs.accepted);
  let actor: Actor | null = null;
  let checked: FlagSet | null = null;
  if (credentials === null) {
    if (!needs.open) {
      answering.log('Refused: no credential', { method: needs.method });
      answering.setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException({ statusCode: 401, error: 'Unauthorized', message: missingMessage(needs.accepted) });
    }
  } else {
    const withMethod: RequestLike & { method?: string } = { headers: credentials.headers, method: needs.method };
    const result: CheckedRequest = await server.check(withMethod, { strict: needs.strict });
    if (result.ok) {
      actor = result.actor;
      // Read for the workspace check on a write: a gate on this request uses it, not a second call.
      checked = result.flags ?? null;
    } else if (!needs.open) {
      refuse(options, answering, result.error);
    } else {
      // An open route: a credential that does not check out is ignored, never trusted.
      answering.log('Public route: the credential did not check out and is ignored', { code: result.error.code });
    }
  }

  let flags: Promise<FlagSet> | null = null;
  const readFlags = (): Promise<FlagSet> => {
    // Flags are read for the caller that checked out, a person or a key, never with a credential that failed its check.
    // With no caller (an open route nobody signed in to, or one whose credential failed) Bridge answers as it does for
    // any visitor: only flags with no rule, with no credential sent. The route's own key is never used for a stranger.
    flags ??= actor === null ? server.flags.forVisitor() : checked !== null ? Promise.resolve(checked) : server.flags.forRequest(credentials as RequestLike, {}, workspaceOption(actor, request));
    return flags;
  };

  // A key is protected by default: on a route no flag gates it is refused, unless the developer opened the route.
  if (actor !== null && isKeyActor(actor) && needs.featureFlag === undefined && !needs.open) {
    answering.log('Refused: a key on a route with no flag gate', { method: needs.method, kind: actor.kind });
    throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', message: KEY_ROUTE_MESSAGE, code: 'KEY_ROUTE_NOT_OPEN' });
  }
  if (needs.featureFlag !== undefined) {
    const results = await readFlags();
    const unmet = unmetFlag(results, needs.featureFlag);
    if (unmet !== null) {
      answering.log('Refused: flag off', { flag: unmet });
      throw featureRefusal(featureRefusalBody(results, unmet, options.manageRoute ?? BRIDGE_DEFAULTS.manageRoute));
    }
  }
  answering.log('Allowed', { method: needs.method, kind: actor?.kind ?? 'anonymous' });
  return { actor, flags: readFlags };
}

/** `{ workspace }` for a key that names one, nothing for a person or a key that names none. */
function workspaceOption(actor: Actor | null, request: HttpRequestLike): { workspace?: string } {
  const workspace = actor !== null && isKeyActor(actor) ? workspaceNamedBy((name) => header(request, name)) : undefined;
  return workspace === undefined ? {} : { workspace };
}

/** Only the headers the route accepts, so a second credential can never decide. Null when none of them came. */
function credentialsFor(request: HttpRequestLike, accepted: AuthType): RequestLike | null {
  const authorization = header(request, 'authorization');
  const apiKey = header(request, 'x-api-key');
  const bearer = authorization !== undefined && /^Bearer\s+\S/i.test(authorization) ? authorization : undefined;
  if (accepted === 'jwt') return bearer === undefined ? null : { headers: { authorization: bearer } };
  if (accepted === 'api_token') return apiKey === undefined || apiKey === '' ? null : { headers: { 'x-api-key': apiKey } };
  if (bearer === undefined && (apiKey === undefined || apiKey === '')) return null;
  // Both came: the person's token decides, as it did in 0.x.
  return bearer !== undefined ? { headers: { authorization: bearer } } : { headers: { 'x-api-key': apiKey as string } };
}

function missingMessage(accepted: AuthType): string {
  if (accepted === 'jwt') return 'This endpoint needs a signed-in person: send Authorization: Bearer <token>.';
  if (accepted === 'api_token') return 'This endpoint needs a key: send x-api-key.';
  return 'This endpoint needs a credential: Authorization: Bearer <token>, or x-api-key.';
}

function refuse(options: Pick<BridgeModuleOptions, 'manageRoute'>, answering: Answering, error: unknown): never {
  // A workspace locked for payment: 0.9's 402 body (`BILLING_GATE_ENGAGED`), with Bridge's problem beside it.
  const locked = billingLockedFrom(error, options.manageRoute ?? BRIDGE_DEFAULTS.manageRoute);
  if (locked !== null) {
    answering.log('Refused: the workspace is locked for payment', { status: 402, code: 'BILLING_GATE_ENGAGED' });
    throw locked;
  }
  // Bridge's own other refusals for a write (403 workspace not active, 503 cannot be told): the problem as the body.
  if (isBridgeError(error) && error.problem !== null && [402, 403, 503].includes(error.status)) {
    answering.log('Refused: the workspace cannot be written to', { status: error.status, code: error.code });
    if (error.status === 503) answering.setHeader('Retry-After', '5');
    throw new HttpException(error.problem, error.status);
  }
  if (isBridgeError(error) && error.status === 503) {
    answering.log('Unavailable: Bridge cannot be checked right now', { code: error.code });
    answering.setHeader('Retry-After', '5');
    throw new ServiceUnavailableException({ statusCode: 503, error: 'Service Unavailable', message: 'Credentials cannot be checked right now; try again shortly.' });
  }
  const code = isBridgeError(error) ? (error.code ?? 'invalid_token') : 'invalid_token';
  answering.log('Refused: the credential did not check out', { code });
  const description = code === 'revoked' ? 'Access was taken away' : 'The credential is not valid';
  answering.setHeader('WWW-Authenticate', `Bearer error="invalid_token", error_description="${description}"`);
  throw new UnauthorizedException({ statusCode: 401, error: 'Unauthorized', message: description, code });
}
