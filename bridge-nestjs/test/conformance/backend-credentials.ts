/**
 * The backend credentials reference (TBP-412), as data: what every backend 1.0 package accepts and refuses. bridge-nestjs
 * 1.0 is the reference; each backend port (the Next.js server helper, Express) runs these same rows against its own
 * routes and must give the same status and code. A row it cannot meet is a gap: fixed in bridge-nestjs first, then ported.
 *
 * Words: a "person" sends `Authorization: Bearer <token>`; a key sends `x-api-key` (the app key, or a workspace key that
 * names its workspace). A route accepts a person, a key, or either. A gated route needs the flag `reports`; an ungated
 * route has no flag gate; an open route is marked public by the developer.
 */

export type Credential =
  | 'none'
  | 'person'
  | 'app-key'
  | 'workspace-key'
  /** A key of another app, or one that is not a key at all: it does not check out. */
  | 'other-app-key'
  /** A person's token whose session was ended, or a key that was revoked: on the revocation list. */
  | 'revoked'
  /** Bridge cannot be checked (the revocation list is too far behind, or Bridge does not answer). */
  | 'bridge-down'
  /** A person's write while Bridge does not answer the workspace check within the SDK's 10 second limit (TBP-1041). */
  | 'bridge-silent'
  /** A person's token and a key that does not check out, both on the same request. */
  | 'person-and-bad-key';

export type Route = 'gated' | 'ungated' | 'open' | 'people-only' | 'keys-only';

export interface Row {
  readonly line: string;
  readonly credential: Credential;
  readonly route: Route;
  readonly method?: 'GET' | 'POST';
  /** The flag `reports` for this caller. @default true */
  readonly flagOn?: boolean;
  /** The caller's workspace. @default 'active' */
  readonly workspace?: 'active' | 'suspended' | 'locked';
  readonly status: number;
  /** The body's `code`, where the reference names one. */
  readonly code?: string;
  /** Part of the body's `message`, where the reference names one. */
  readonly message?: string;
  /** For a 200: the kind of caller the handler sees. */
  readonly caller?: 'person' | 'app_key' | 'service_account_key';
}

export const BACKEND_CREDENTIALS: readonly Row[] = [
  // Accepts
  { line: 'accepts a signed-in person on a gated route', credential: 'person', route: 'gated', status: 200, caller: 'person' },
  { line: 'accepts the app key on a gated route', credential: 'app-key', route: 'gated', status: 200, caller: 'app_key' },
  { line: 'accepts a workspace key on a gated route', credential: 'workspace-key', route: 'gated', status: 200, caller: 'service_account_key' },
  { line: 'when both come, only the accepted header counts: the token decides', credential: 'person-and-bad-key', route: 'gated', status: 200, caller: 'person' },
  { line: 'a route for people only takes no key', credential: 'app-key', route: 'people-only', status: 401, message: 'needs a signed-in person' },
  { line: 'a route for keys only takes no person', credential: 'person', route: 'keys-only', status: 401, message: 'needs a key' },
  // Refuses: no credential
  { line: 'no credential: 401, with the message for either', credential: 'none', route: 'gated', status: 401, message: 'needs a credential' },
  { line: 'no credential on a route for people: 401, saying a person is needed', credential: 'none', route: 'people-only', status: 401, message: 'needs a signed-in person' },
  { line: 'no credential on a route for keys: 401, saying a key is needed', credential: 'none', route: 'keys-only', status: 401, message: 'needs a key' },
  // Checks
  { line: 'a credential that does not check out: 401 invalid_token', credential: 'other-app-key', route: 'gated', status: 401, code: 'invalid_token' },
  { line: 'a revoked key or ended session: 401 revoked', credential: 'revoked', route: 'gated', status: 401, code: 'revoked' },
  { line: 'while Bridge cannot be checked: 503, never yes', credential: 'bridge-down', route: 'gated', status: 503 },
  { line: 'Bridge does not answer for 10 seconds: a person\'s write answers 503 in time, never hangs', credential: 'bridge-silent', route: 'gated', method: 'POST', status: 503 },
  // Gates
  { line: 'a key on a route with no flag gate: 403 KEY_ROUTE_NOT_OPEN', credential: 'app-key', route: 'ungated', status: 403, code: 'KEY_ROUTE_NOT_OPEN' },
  { line: 'a key on a route the developer opened: through', credential: 'app-key', route: 'open', status: 200 },
  { line: 'a person on a route with no flag gate: through', credential: 'person', route: 'ungated', status: 200, caller: 'person' },
  { line: 'a flag that is off, for a person: 403 with the feature-refusal body', credential: 'person', route: 'gated', flagOn: false, status: 403, code: 'FEATURE_OFF' },
  { line: 'a flag that is off, for a key: 403 with the feature-refusal body', credential: 'app-key', route: 'gated', flagOn: false, status: 403, code: 'FEATURE_OFF' },
  // The workspace
  { line: 'a write to a workspace locked for payment: 402 BILLING_GATE_ENGAGED', credential: 'person', route: 'gated', method: 'POST', workspace: 'locked', status: 402, code: 'BILLING_GATE_ENGAGED' },
  { line: 'a read in a workspace locked for payment: through', credential: 'person', route: 'gated', method: 'GET', workspace: 'locked', status: 200, caller: 'person' },
  { line: 'a write to a workspace that is not active: 403', credential: 'person', route: 'gated', method: 'POST', workspace: 'suspended', status: 403 },
];
