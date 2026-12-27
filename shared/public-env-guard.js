/**
 * Stops a secret from reaching browser code.
 *
 * Vite copies every setting whose name starts with VITE_ into the page, used or
 * not, because src/services/runtime.ts and src/services/runtime-config.ts read
 * the whole import.meta.env object. So a secret under a public name is
 * published on the next build. vite.config.ts runs both checks on every build.
 *
 * Messages name settings and files only. They never contain a value.
 */

/**
 * VITE_ is copied into the page. PUBLIC_ is the same thing in the blog's build.
 * This project does not copy NEXT_PUBLIC_, but another framework does, and the
 * name says public. No secret may have any of the three.
 */
const PUBLIC_NAME = /^(?:VITE|NEXT_PUBLIC|PUBLIC)_/;

/**
 * AUTH skips AUTHOR, because the host adds VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME by
 * itself. PWD needs an underscore before it, because PWD alone is the shell's
 * current folder.
 */
const SECRET_NAME =
  /TOKEN|SECRET|KEY|PASSW|PASSPHRASE|_PASS(?![A-Z])|_\w*PWD|CREDENTIAL|PRIVATE|BEARER|AUTH(?!OR(?!IZ))/i;

/**
 * Public by design: the provider prints these for use in a browser. Add a name
 * here only if its provider documents the value as safe to publish.
 */
export const PUBLIC_BY_DESIGN = new Set([
  'VITE_CLERK_PUBLISHABLE_KEY',
  'VITE_VAPID_PUBLIC_KEY',
]);

/** Server copies of public keys, and names of request headers. Allowed in a page. */
const HARMLESS_NAME = /PUBLIC_KEY|PUBLISHABLE_KEY|_HEADER$/i;

/** The host fills this in. It is prose, so a checksum in it is not a secret. */
const COMMIT_MESSAGE = 'VITE_VERCEL_GIT_COMMIT_MESSAGE';

/** Long hex strings and the well-known shapes of private keys and tokens. */
const SECRET_VALUE =
  /^(?:[0-9a-f]{48,}|sk[-_][\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abeoprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/i;

/** https://name:password@host */
const ADDRESS_WITH_PASSWORD = /\/\/[^/\s@]*:[^/\s@]+@/;

/** Shorter values are ordinary words often enough to raise false alarms. */
const MIN_SECRET_LENGTH = 16;

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Array<{ name: string, value: string }>} server-only secrets, one row per value
 */
function serverSecrets(env) {
  const rows = [];
  for (const [name, raw] of Object.entries(env)) {
    if (!raw || PUBLIC_NAME.test(name) || HARMLESS_NAME.test(name) || !SECRET_NAME.test(name)) continue;
    // Some settings hold a comma-separated list of keys.
    for (const part of raw.split(',')) {
      const value = part.trim();
      const isPlainUrl = /^https?:\/\/[^@]*$/.test(value);
      if (value.length >= MIN_SECRET_LENGTH && !isPlainUrl) rows.push({ name, value });
    }
  }
  return rows;
}

/** @param {string} value a whole setting, which may be an address or a list */
function holdsSecretShape(value) {
  return ADDRESS_WITH_PASSWORD.test(value) || value.split(/[^\w.-]+/).some((part) => SECRET_VALUE.test(part));
}

/** @param {string} value @returns {boolean} true for ?token=... with a long value */
function hasSecretParameter(value) {
  return [...value.matchAll(/[?&#;]([\w.-]+)=([^&#;\s]+)/g)].some(
    ([, name, text]) => text.length >= MIN_SECRET_LENGTH && SECRET_NAME.test(`_${name}`),
  );
}

/**
 * Settings that would be published and look like a secret.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]} one plain sentence per problem
 */
export function findPublicSecrets(env) {
  const secrets = serverSecrets(env);
  const problems = [];
  for (const [name, raw] of Object.entries(env)) {
    const value = raw?.trim();
    if (!value || !PUBLIC_NAME.test(name)) continue;
    const isProse = name === COMMIT_MESSAGE;
    const twin = secrets.find((s) => value.includes(s.value));
    if (twin) {
      problems.push(`${name} holds the value of the server setting ${twin.name}.`);
    } else if (!isProse && holdsSecretShape(value)) {
      problems.push(`${name} holds a value that looks like a token, a password or a private key.`);
    } else if (!isProse && hasSecretParameter(value)) {
      problems.push(`${name} holds an address with a secret-looking parameter.`);
    } else if (SECRET_NAME.test(name) && !PUBLIC_BY_DESIGN.has(name)) {
      problems.push(`${name} has a name that says it is a secret.`);
    }
  }
  return problems;
}

/**
 * Server-only secrets whose value appears in a built file.
 *
 * @param {Record<string, string>} files file name to text
 * @param {Record<string, string | undefined>} env
 * @returns {string[]} one plain sentence per problem
 */
export function findSecretsInOutput(files, env) {
  const secrets = serverSecrets(env);
  const problems = [];
  for (const [file, text] of Object.entries(files)) {
    for (const name of new Set(secrets.filter((s) => text.includes(s.value)).map((s) => s.name))) {
      problems.push(`${file} contains the value of the server setting ${name}.`);
    }
  }
  return problems;
}

/**
 * @param {string[]} problems
 * @returns {void} throws when there is a problem
 */
export function failOnProblems(problems) {
  if (problems.length === 0) return;
  throw new Error(
    [
      'Build stopped: a secret would be published in browser code.',
      ...problems.map((p) => `  - ${p}`),
      'Settings that start with VITE_ (or PUBLIC_ in the blog) are copied into the page for every visitor.',
      'NEXT_PUBLIC_ is not copied here, but the name says public, so no secret may have it either.',
      'Remove the setting, or give it a name without that prefix and read it in a server route under api/.',
      'If the value has already been deployed, replace it: removing it does not make it secret again.',
    ].join('\n'),
  );
}
