import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

it('the page header and footer link to the source of this copy, next to the original', () => {
  const layout = read('src/app/panel-layout.ts');
  const source = layout.match(/const FORK_SOURCE_URL = '([^']+)'/)?.[1];
  assert.ok(source, 'the page names no source for this copy');
  assert.ok(read('NOTICE').includes(source), 'NOTICE names a different address');

  const header = layout.slice(layout.indexOf('<div class="header">'), layout.indexOf('id="regionSelect"'));
  const footer = layout.slice(layout.indexOf('<footer class="site-footer">'), layout.indexOf('</footer>'));
  for (const part of [header, footer]) assert.ok(part.includes('href="${FORK_SOURCE_URL}"'));
  assert.ok(layout.includes('href="https://github.com/koala73/worldmonitor"'), 'the original must stay credited');
});
