import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, loadConfigFromFile } from 'vite';
import { failOnProblems, findPublicSecrets, findSecretsInOutput } from '../shared/public-env-guard.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Made-up values. None of them opens anything.
const DUMMY_HEX = '0123456789abcdef'.repeat(4);
const DUMMY_PLAIN = 'dummy-value-for-tests-only';
const DUMMY_PUBLIC_KEY = 'Bx9_'.repeat(21);

describe('findPublicSecrets', () => {
  it('refuses the setting that caused this check', () => {
    const problems = findPublicSecrets({ VITE_DYNAMIC_EXPERTS_API_TOKEN: DUMMY_HEX });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /VITE_DYNAMIC_EXPERTS_API_TOKEN/);
  });

  for (const name of [
    'VITE_RELAY_TOKEN',
    'VITE_RELAY_SHARED_SECRET',
    'VITE_AISSTREAM_API_KEY',
    'VITE_ADMIN_PASSWORD',
    'NEXT_PUBLIC_DYNAMIC_EXPERTS_API_TOKEN',
    'PUBLIC_BLOG_API_KEY',
    'VITE_api_token',
    'VITE_RELAY_AUTH',
    'VITE_AUTHORIZATION',
    'VITE_DB_PWD',
    'VITE_DBPWD',
    'VITE_PROXY_PASS',
  ]) {
    it(`refuses ${name} by its name`, () => {
      assert.match(findPublicSecrets({ [name]: DUMMY_PLAIN }).join(), new RegExp(name));
    });
  }

  it('refuses a token under a harmless name', () => {
    assert.equal(findPublicSecrets({ VITE_RELAY_ID: DUMMY_HEX }).length, 1);
  });

  it('refuses a copy of a server secret under a harmless name', () => {
    const problems = findPublicSecrets({ VITE_RELAY_ID: DUMMY_PLAIN, MIL_RELAY_TOKEN: DUMMY_PLAIN });
    assert.match(problems.join(), /VITE_RELAY_ID.*MIL_RELAY_TOKEN/);
  });

  for (const [what, value] of [
    ['a token inside an address', `https://relay.example.com/feed?id=${DUMMY_HEX}`],
    ['a token in the path of an address', `https://relay.example.com/${DUMMY_HEX}/feed`],
    ['a short token in a named parameter', `https://relay.example.com/?a=1&api_key=${DUMMY_PLAIN}`],
    ['an address with a password', 'https://someone:dummy@relay.example.com/feed'],
    ['a Bearer header', `Bearer ${DUMMY_HEX}`],
    ['one token in a list', `first,${DUMMY_HEX}`],
  ]) {
    it(`refuses ${what} under a harmless name`, () => {
      const problems = findPublicSecrets({ VITE_RELAY_URL: value });
      assert.equal(problems.length, 1);
      assert.match(problems[0], /VITE_RELAY_URL/);
      assert.ok(!problems[0].includes(DUMMY_HEX) && !problems[0].includes(DUMMY_PLAIN));
    });
  }

  it('refuses a server secret inside an address', () => {
    const problems = findPublicSecrets({
      VITE_RELAY_URL: `https://relay.example.com/${DUMMY_PLAIN}`,
      relay_token: DUMMY_PLAIN,
    });
    assert.match(problems.join(), /VITE_RELAY_URL.*relay_token/);
  });

  it('refuses a private key in a public-key setting', () => {
    const problems = findPublicSecrets({ VITE_CLERK_PUBLISHABLE_KEY: `sk_test_${'x'.repeat(24)}` });
    assert.equal(problems.length, 1);
  });

  it('allows the public settings this project uses', () => {
    assert.deepEqual(
      findPublicSecrets({
        VITE_VARIANT: 'full',
        VITE_OPENSKY_RELAY_URL: 'https://relay.example.com',
        VITE_AISSTREAM_WS_URL: 'wss://stream.example.com/v0/stream',
        VITE_CLERK_PUBLISHABLE_KEY: 'pk_test_example',
        CLERK_PUBLISHABLE_KEY: 'pk_test_example',
        VITE_VAPID_PUBLIC_KEY: DUMMY_PUBLIC_KEY,
        VAPID_PUBLIC_KEY: DUMMY_PUBLIC_KEY,
        VITE_VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40),
        VITE_EMPTY_TOKEN: '',
      }),
      [],
    );
  });

  it('allows the settings that the host adds to every build', () => {
    assert.deepEqual(
      findPublicSecrets({
        VITE_VERCEL_ENV: 'production',
        VITE_VERCEL_URL: 'project-abc123-team.example.app',
        VITE_VERCEL_DEPLOYMENT_ID: 'dpl_AbCdEfGhIjKlMnOpQrStUvWxYz12',
        VITE_VERCEL_PROJECT_ID: 'prj_AbCdEfGhIjKlMnOpQrStUvWxYz12',
        VITE_VERCEL_GIT_COMMIT_AUTHOR_LOGIN: 'someone',
        VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME: 'Some One',
        VITE_VERCEL_GIT_COMMIT_MESSAGE: `chore: pin image to sha256:${DUMMY_HEX}`,
        VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG:
          '{"analytics":{"scriptSrc":"/0123456789abcdef/script.js","viewEndpoint":"/0123456789abcdef/view"}}',
        PWD: '/work/project',
        VITE_PROJECT_PATH: '/work/project',
      }),
      [],
    );
  });

  it('allows ordinary addresses', () => {
    assert.deepEqual(
      findPublicSecrets({
        VITE_SENTRY_DSN: `https://${'0a'.repeat(16)}@o1.ingest.example.com/12`,
        VITE_PMTILES_URL: 'https://tiles.example.com/world.pmtiles?v=20261227&author=someone-with-a-long-name',
      }),
      [],
    );
  });

  it('leaves server-only settings alone', () => {
    assert.deepEqual(findPublicSecrets({ MIL_RELAY_TOKEN: DUMMY_HEX, AIS_RELAY_TOKEN: DUMMY_HEX }), []);
  });

  it('never repeats the value in a message', () => {
    const env = { VITE_A_TOKEN: DUMMY_HEX, VITE_B: DUMMY_PLAIN, MIL_RELAY_TOKEN: DUMMY_PLAIN };
    const found = [
      ...findPublicSecrets(env),
      ...findSecretsInOutput({ 'a.js': DUMMY_PLAIN }, env),
    ];
    assert.equal(found.length, 3);
    assert.throws(
      () => failOnProblems(found),
      (err) => !err.message.includes(DUMMY_HEX) && !err.message.includes(DUMMY_PLAIN),
    );
  });
});

describe('findSecretsInOutput', () => {
  it('names the file and the server setting', () => {
    const problems = findSecretsInOutput(
      { 'panels.js': `x="${DUMMY_PLAIN}"`, 'clean.js': 'x=1' },
      { MIL_RELAY_TOKEN: DUMMY_PLAIN },
    );
    assert.deepEqual(problems, ['panels.js contains the value of the server setting MIL_RELAY_TOKEN.']);
  });

  it('checks each key in a comma-separated list', () => {
    const env = { WORLDMONITOR_VALID_KEYS: `first-key-not-in-file, ${DUMMY_PLAIN}` };
    assert.equal(findSecretsInOutput({ 'a.js': DUMMY_PLAIN }, env).length, 1);
  });

  it('ignores short values and plain addresses', () => {
    const env = { RELAY_KEY: 'short', TOKEN_ENDPOINT: 'https://auth.example.com/token' };
    assert.deepEqual(findSecretsInOutput({ 'a.js': 'short https://auth.example.com/token' }, env), []);
  });
});

describe('findSecretsInOutput leaves harmless names alone', () => {
  it('ignores header names, commit authors and the current folder', () => {
    const env = {
      RELAY_AUTH_HEADER: 'x-worldmonitor-relay-key',
      VERCEL_GIT_COMMIT_AUTHOR_NAME: 'Someone With A Long Name',
      PWD: '/work/some/long/project/folder',
    };
    assert.deepEqual(findSecretsInOutput({ 'a.js': Object.values(env).join(' ') }, env), []);
  });
});

describe('vite.config.ts runs the checks', () => {
  const added = ['VITE_RELAY_TOKEN', 'MIL_RELAY_TOKEN'];
  afterEach(() => { for (const name of added) delete process.env[name]; });

  const load = (command) =>
    loadConfigFromFile({ command, mode: 'production' }, join(root, 'vite.config.ts'), root);

  it('stops a build that has a secret under a public name', async () => {
    process.env.VITE_RELAY_TOKEN = DUMMY_HEX;
    await assert.rejects(load('build'), /Build stopped[\s\S]*VITE_RELAY_TOKEN/);
  });

  it('stops a build whose output contains a server secret', async () => {
    const { config } = await load('build');
    const plugin = config.plugins.flat().find((p) => p?.name === 'no-secrets-in-output');
    assert.ok(plugin, 'the output check is not in the plugin list');

    const buildWith = (text) => build({
      configFile: false,
      envFile: false,
      logLevel: 'silent',
      root,
      publicDir: false,
      plugins: [
        {
          name: 'one-line-entry',
          resolveId: (id) => (id === 'virtual:entry' ? id : null),
          load: (id) => (id === 'virtual:entry' ? `globalThis.x = ${JSON.stringify(text)};` : null),
        },
        plugin,
      ],
      build: { write: false, rollupOptions: { input: 'virtual:entry' } },
    });

    process.env.MIL_RELAY_TOKEN = DUMMY_PLAIN;
    await assert.rejects(buildWith(DUMMY_PLAIN), /MIL_RELAY_TOKEN/);
    await buildWith('nothing to see here');
  });
});

describe('browser code asks for no secret', () => {
  function* sources(dir) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) yield* sources(path);
      else if (/\.tsx?$/.test(entry.name)) yield path;
    }
  }

  it('no file under src, lib, panels or variants names a secret-looking public setting', () => {
    const hits = [];
    for (const dir of ['src', 'lib', 'panels', 'variants']) {
      for (const file of sources(dir)) {
        for (const [name] of readFileSync(join(root, file), 'utf8').matchAll(/\b(?:VITE|NEXT_PUBLIC)_\w+/g)) {
          if (findPublicSecrets({ [name]: 'x' }).length > 0) hits.push(`${file}: ${name}`);
        }
      }
    }
    assert.deepEqual(hits, []);
  });
});
