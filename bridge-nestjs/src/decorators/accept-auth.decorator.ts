import { SetMetadata } from '@nestjs/common';

/**
 * Which credentials a route takes (`accept`, naming table D3):
 * - `jwt`: a person's (or a job's) access token, `Authorization: Bearer`;
 * - `api_token`: a key, `x-api-key` (personal, service account or the app's own);
 * - `any` (the default): either; when both come, the token decides.
 *
 * `both` is NestJS's older word for `any` and does the same.
 */
export type AuthType = 'jwt' | 'api_token' | 'any' | 'both';

export const ACCEPT_AUTH_KEY = 'bridge:acceptAuth';

export const AcceptAuth = (type: AuthType) => SetMetadata(ACCEPT_AUTH_KEY, type);
