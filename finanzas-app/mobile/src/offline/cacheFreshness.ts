import { API_BASE_URL } from '../config/api';
import { havanaParts } from '../utils/dates';

/**
 * S12 (offline month independence).
 *
 * Endpoints that answer "this month" without a month parameter keep returning a
 * payload that belongs to the month it was saved in. If that saved copy is from
 * a previous America/Havana month, serving it silently would show last month's
 * numbers as this month's. Policy per endpoint:
 *
 * - `fail`: the payload is money of the current month (`/summary` home hero and
 *   `/budget` monthly plan). A previous-month copy is never served: the request
 *   fails so the screen keeps its normal offline/empty state and the offline
 *   banner stays visible. Showing last month's remaining as this month's would
 *   lie about money.
 * - `notice`: the payload can be compared/used across months (`/net-worth`,
 *   `/emergency-fund/coverage`, `/purchases/lists`). The saved copy is served,
 *   and the offline banner shows "Datos guardados el <fecha>" (the cached copy
 *   is never presented as current data without that visible notice).
 *
 * Any other request is already scoped by an explicit month parameter or query
 * key (e.g. `/household-expenses?month=2026-10`, `/summary/budget-spending?month=...`),
 * so its cache entry is only ever read for that same key.
 */
export type StaleCachePolicy = 'fail' | 'notice';

const MONTH_SCOPED_WITHOUT_PARAM: Array<[RegExp, StaleCachePolicy]> = [
  [/^\/summary(?:[?#]|$)/, 'fail'],
  [/^\/budget(?:[?#]|\/|$)/, 'fail'],
  [/^\/net-worth(?:[?#]|\/|$)/, 'notice'],
  [/^\/(?:emergency-fund\/coverage|emergency-fund-coverage)(?:[?#]|$)/, 'notice'],
  [/^\/(?:purchases\/lists|purchase-lists)(?:[?#]|\/|$)/, 'notice'],
];

/** Strips the API base URL / origin so the policy rules always see the endpoint path. */
function relativeUrl(url: string): string {
  const base = API_BASE_URL.replace(/\/+$/, '');
  if (url.startsWith(base)) return url.slice(base.length) || '/';
  const absolute = /^https?:\/\/[^/]+(\/.*)?$/i.exec(url);
  if (!absolute) return url;
  const path = absolute[1] ?? '/';
  const apiPath = /^\/api\/v\d+(\/.*)?$/i.exec(path);
  return apiPath ? apiPath[1] ?? '/' : path;
}

/** The staleness policy for a month-scoped endpoint without a month parameter, or null if not one. */
export function staleCachePolicyForUrl(url: string | undefined): StaleCachePolicy | null {
  if (!url) return null;
  const path = relativeUrl(url);
  const match = MONTH_SCOPED_WITHOUT_PARAM.find(([pattern]) => pattern.test(path));
  return match ? match[1] : null;
}

/** True when `at` falls in an America/Havana calendar month before the one `now` is in. */
export function isPreviousHavanaMonth(at: number, now: Date = new Date()): boolean {
  const saved = havanaParts(new Date(at));
  const current = havanaParts(now);
  return saved.year * 12 + saved.month < current.year * 12 + current.month;
}

/**
 * Whether a cached response may be served. Same Havana month: always. Previous
 * Havana month: only if the endpoint is notice-only (never for `fail` endpoints).
 */
export function canServeCachedResponse(url: string | undefined, at: number, now: Date = new Date()): boolean {
  if (!isPreviousHavanaMonth(at, now)) return true;
  return staleCachePolicyForUrl(url) !== 'fail';
}
