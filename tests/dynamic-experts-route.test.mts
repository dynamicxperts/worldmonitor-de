import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import handler from '../api/dynamic-experts.ts';
import { dynamicExpertsClient } from '../lib/dynamic-experts-client.ts';
import { PREMIUM_RPC_PATHS } from '../src/shared/premium-paths.ts';

// Made-up values. None of them opens anything.
const OPERATOR_KEY = 'dummy-operator-key';
const TOKEN = 'dummy-outbound-token';

const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
let calls: Array<{ url: string; auth: string | null }> = [];

function upstream(status: number, body: unknown = { ok: true }): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
}

function ask(query: string, key: string | null = OPERATOR_KEY, method = 'GET'): Promise<Response> {
  const headers: Record<string, string> = key === null ? {} : { 'X-WorldMonitor-Key': key };
  return handler(new Request(`https://globe.example.com/api/dynamic-experts?${query}`, { method, headers }));
}

beforeEach(() => {
  calls = [];
  process.env.WORLDMONITOR_VALID_KEYS = `other-key,${OPERATOR_KEY}`;
  process.env.DYNAMIC_EXPERTS_API_TOKEN = TOKEN;
  delete process.env.DYNAMIC_EXPERTS_API_BASE;
  delete process.env.BYPASS_AUTH;
  upstream(200);
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...savedEnv };
});

describe('api/dynamic-experts: who may ask', () => {
  it('refuses a caller with no key, a wrong key or an anonymous session token', async () => {
    for (const key of [null, '', 'wrong', 'wms_anything', TOKEN]) {
      assert.equal((await ask('resource=mc-health', key)).status, 401);
    }
    assert.equal(calls.length, 0);
  });

  it('BYPASS_AUTH does not open it', async () => {
    process.env.BYPASS_AUTH = 'true';
    assert.equal((await ask('resource=wr-targets', null)).status, 401);
    assert.equal(calls.length, 0);
  });

  it('refuses everyone when no operator key is set', async () => {
    delete process.env.WORLDMONITOR_VALID_KEYS;
    assert.equal((await ask('resource=mc-health', '')).status, 401);
    assert.equal((await ask('resource=mc-health')).status, 401);
  });

  it('is off when the token is not set', async () => {
    delete process.env.DYNAMIC_EXPERTS_API_TOKEN;
    assert.equal((await ask('resource=mc-health')).status, 503);
    assert.equal(calls.length, 0);
  });

  it('is read-only', async () => {
    assert.equal((await ask('resource=mc-health', OPERATOR_KEY, 'POST')).status, 405);
  });
});

describe('api/dynamic-experts: what it asks for', () => {
  it('adds the token on the server and keeps it out of the answer', async () => {
    const resp = await ask('resource=mc-intel&severity=high&limit=25');
    assert.equal(resp.status, 200);
    assert.deepEqual(calls, [{
      url: 'https://wm-out.api.sudoself.com/v1/mc/intel?severity=high&limit=25',
      auth: `Bearer ${TOKEN}`,
    }]);
    assert.equal(resp.headers.get('cache-control'), 'private, no-store');
    const all = (await resp.text()) + JSON.stringify([...resp.headers]);
    assert.ok(!all.includes(TOKEN));
  });

  it('refuses unknown resources and odd parameters', async () => {
    for (const query of [
      '',
      'resource=nope',
      'resource=constructor',
      'resource=../v1/mc/health',
      'resource=jet-owner',
      'resource=jet-owner&icao24=../../mc/health',
      'resource=mc-intel&severity=all',
      'resource=mc-intel&limit=100000',
    ]) {
      assert.equal((await ask(query)).status, 400, query);
    }
    assert.equal(calls.length, 0);
  });

  it('drops parameters it does not know', async () => {
    await ask('resource=mc-health&debug=1');
    assert.equal(calls[0]?.url, 'https://wm-out.api.sudoself.com/v1/mc/health');
  });

  it('keeps upstream errors private', async () => {
    for (const [from, to] of [[401, 502], [403, 502], [500, 502], [404, 404]] as const) {
      upstream(from, { detail: 'internal' });
      const resp = await ask('resource=mc-health');
      assert.equal(resp.status, to);
      assert.ok(!(await resp.text()).includes('internal'));
    }
  });
});

describe('browser client', () => {
  it('every method reaches a resource the route serves, with no token of its own', async () => {
    const seen: string[] = [];
    // Stand in for the browser: hand each call to the route, which then calls upstream.
    const browserFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('authorization'), null);
      assert.ok(String(input).startsWith('/api/dynamic-experts?'), String(input));
      seen.push(String(input));
      headers.set('X-WorldMonitor-Key', OPERATOR_KEY);
      upstream(200);
      const resp = await handler(new Request(new URL(String(input), 'https://globe.example.com'), { headers }));
      globalThis.fetch = browserFetch;
      return resp;
    }) as typeof fetch;
    globalThis.fetch = browserFetch;

    await dynamicExpertsClient.getJetOwner('A12345');
    await dynamicExpertsClient.getMissionControlHealth();
    await dynamicExpertsClient.getMissionControlIntel();
    await dynamicExpertsClient.getUltracrustyTopStories();
    await dynamicExpertsClient.getUltracrustyCompetitors();
    await dynamicExpertsClient.getWarRoomTargets();
    await dynamicExpertsClient.getWarRoomSuspects();
    await dynamicExpertsClient.getMagicRockHighlights();

    assert.equal(seen.length, 8);
    assert.deepEqual(calls.map((c) => new URL(c.url).pathname), [
      '/v1/jet/owner-by-icao24/a12345',
      '/v1/mc/health',
      '/v1/mc/intel',
      '/v1/uc/top-stories',
      '/v1/uc/competitors',
      '/v1/wr/targets',
      '/v1/wr/suspects',
      '/v1/mr/highlights',
    ]);
  });

  it('the web client sends the operator key to this route', () => {
    assert.ok(PREMIUM_RPC_PATHS.has('/api/dynamic-experts'));
  });
});
