/**
 * Server route for the Dynamic Experts panels.
 *
 * The outbound API needs a Bearer token. The browser must never hold it, so the
 * panels call this route and the route adds the token. It is read-only and only
 * reaches the paths listed in RESOURCES.
 *
 * Closed by default. It answers a caller only when both are set on the server:
 *   - DYNAMIC_EXPERTS_API_TOKEN: the outbound API token.
 *   - WORLDMONITOR_VALID_KEYS: operator keys. The caller sends one of them in
 *     X-WorldMonitor-Key.
 *
 * It does not use validateApiKey(): that helper waves every GET through when
 * BYPASS_AUTH=true, and it accepts anonymous session tokens that anyone can
 * mint. Some of this data is internal, so neither is enough here.
 */

// @ts-expect-error — JS module, no declaration file
import { timingSafeIncludes } from './_crypto.js';
// @ts-expect-error — JS module, no declaration file
import { jsonResponse } from './_json-response.js';

export const config = { runtime: 'edge' };

const DEFAULT_API_BASE = 'https://wm-out.api.sudoself.com';
// Below the 5 seconds the browser client waits, so it gets our answer first.
const TIMEOUT_MS = 4_500;

interface Resource {
  path: string;
  /** Query parameters that are passed on, each with the only shape allowed. */
  query?: Record<string, RegExp>;
}

const LIMIT = /^(?:[1-9]\d?|100)$/;

const RESOURCES = new Map<string, Resource>([
  ['jet-owner', { path: '/v1/jet/owner-by-icao24/' }],
  ['mc-health', { path: '/v1/mc/health' }],
  ['mc-intel', { path: '/v1/mc/intel', query: { severity: /^(?:critical|high|medium|low)$/, limit: LIMIT } }],
  ['uc-top-stories', { path: '/v1/uc/top-stories', query: { limit: LIMIT } }],
  ['uc-competitors', { path: '/v1/uc/competitors', query: { limit: LIMIT } }],
  ['wr-targets', { path: '/v1/wr/targets' }],
  ['wr-suspects', { path: '/v1/wr/suspects', query: { screened: /^(?:true|false)$/ } }],
  ['mr-highlights', { path: '/v1/mr/highlights' }],
]);

const ICAO24 = /^[0-9a-f]{6}$/i;

function reply(body: unknown, status: number): Response {
  return jsonResponse(body, status, { 'Cache-Control': 'private, no-store' });
}

/** Path and query for the outbound API, or null when the request is not one we serve. */
function upstreamPath(params: URLSearchParams): string | null {
  const name = params.get('resource') ?? '';
  const resource = RESOURCES.get(name);
  if (!resource) return null;

  if (name === 'jet-owner') {
    const hex = params.get('icao24') ?? '';
    return ICAO24.test(hex) ? `${resource.path}${hex.toLowerCase()}` : null;
  }

  const query = new URLSearchParams();
  for (const [key, shape] of Object.entries(resource.query ?? {})) {
    const value = params.get(key);
    if (value === null) continue;
    if (!shape.test(value)) return null;
    query.set(key, value);
  }
  const suffix = query.toString();
  return suffix ? `${resource.path}?${suffix}` : resource.path;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return reply({ error: 'Method not allowed' }, 405);

  const operatorKeys = (process.env.WORLDMONITOR_VALID_KEYS || '').split(',').filter(Boolean);
  if (!(await timingSafeIncludes(req.headers.get('X-WorldMonitor-Key'), operatorKeys))) {
    return reply({ error: 'Operator key required' }, 401);
  }

  const path = upstreamPath(new URL(req.url).searchParams);
  if (!path) return reply({ error: 'Unknown resource or parameter' }, 400);

  const token = process.env.DYNAMIC_EXPERTS_API_TOKEN;
  if (!token) return reply({ error: 'Not configured' }, 503);

  const base = (process.env.DYNAMIC_EXPERTS_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
  try {
    const upstream = await fetch(`${base}${path}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (upstream.status === 404) return reply({ error: 'Not found' }, 404);
    // 401 and 403 here mean our own token is wrong, not the caller's key.
    if (!upstream.ok) return reply({ error: 'Data source unavailable' }, 502);
    return reply(await upstream.json(), 200);
  } catch (err) {
    const timedOut = (err as Error)?.name === 'TimeoutError';
    return reply({ error: timedOut ? 'Data source timed out' : 'Data source unavailable' }, timedOut ? 504 : 502);
  }
}
