// Why a plan limit could not be checked, in words a developer can act on
// (TBP-1207). The refusal itself never changes: whatever the cause, the
// request is refused with 503 QUOTA_UNAVAILABLE and nothing goes through
// uncounted. Only the message, the `reason` and the log line say which cause
// it was and how to fix it.

import { BridgeError } from '@nebulr-group/bridge-auth-core/server';

/** Which cause it was. */
export type QuotaUnavailableReason =
  /** The app key lacks the privilege the usage route needs (Bridge's 403 `privilege-missing`). */
  | 'missing_privilege'
  /** Bridge refused the app key itself: expired, revoked, unknown or another app's (Bridge's 401). */
  | 'key_refused'
  /** Bridge refused for another reason (any other 4xx). */
  | 'refused'
  /** Bridge could not be reached, did not answer in time, or answered with a server error. */
  | 'unreachable'
  /** The SDK is not set up for it (no app key, a metric name Bridge would refuse). */
  | 'misconfigured';

export interface QuotaUnavailableWhy {
  readonly reason: QuotaUnavailableReason;
  /** For the response and the log: what happened and how to fix it. */
  readonly message: string;
  /** What Bridge (or the SDK) said, for the log only. */
  readonly detail?: string;
}

/** The privilege Bridge's usage routes ask of the app key. */
const USAGE_PRIVILEGE = 'billing.usage:write';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function keyCreate(privilege: string): string {
  return `bridge key create --name <name> --privilege ${privilege}, or on the dashboard's Keys page`;
}

/**
 * The cause of a failed limit check: `action` is `count` for a hold (a unit
 * taken before the work) and `check` for a read of the quota.
 */
export function quotaUnavailableReason(metric: string, error: unknown, action: 'count' | 'check'): QuotaUnavailableWhy {
  const doing = action === 'count' ? `count '${metric}'` : `check the '${metric}' quota`;
  if (!(error instanceof BridgeError)) {
    // Not an answer from Bridge: a bug or a broken fetch. Its words stay in the log, never in the response.
    return {
      reason: 'unreachable',
      message: `Bridge could not be asked to ${doing}, so the request was refused. Try again.`,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  const detail = error.message;
  const { status, code, problem } = error;

  if (status === 403 && code === 'privilege-missing') {
    const privilege = text(problem?.['privilege']) ?? USAGE_PRIVILEGE;
    return {
      reason: 'missing_privilege',
      message: `Bridge refused to ${doing}: the app key lacks ${privilege}. Create a key with that privilege (${keyCreate(privilege)}) and use it as the app key.`,
      detail,
    };
  }

  if (status === 401) {
    const why = text(problem?.['reason']);
    const which =
      why === 'wrong_app'
        ? 'the key belongs to another app'
        : why === 'inactive'
          ? 'the key is expired, revoked or unknown'
          : 'the key is expired, revoked, unknown or not an app key';
    return {
      reason: 'key_refused',
      message: `Bridge refused the app key while trying to ${doing}: ${which}. Create a new key (${keyCreate(USAGE_PRIVILEGE)}) and use it as the app key.`,
      detail,
    };
  }

  if (error.kind === 'network') {
    return { reason: 'unreachable', message: `Bridge could not be reached to ${doing}, so the request was refused. Try again.`, detail };
  }
  if (status >= 500 || status === 429 || status === 408 || error.kind === 'unavailable') {
    return {
      reason: 'unreachable',
      message: `Bridge could not ${action} '${metric}' right now${status > 0 ? ` (it answered ${String(status)})` : ''}, so the request was refused. Try again.`,
      detail,
    };
  }
  if (status === 0) {
    // Refused by the SDK before asking Bridge: no app key, a metric name or workspace Bridge would refuse.
    return { reason: 'misconfigured', message: `The '${metric}' quota could not be checked: ${detail}`, detail };
  }
  return {
    reason: 'refused',
    message: `Bridge refused to ${doing} (${String(status)}${code === null ? '' : ` ${code}`}), so the request was refused.`,
    detail,
  };
}
