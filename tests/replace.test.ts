import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { replace } from '../ts_src/index.ts';

const cases: [latex: string, unicode: string][] = JSON.parse(
  readFileSync(new URL('cases.json', import.meta.url), 'utf8'),
);

for (const [latex, unicode] of cases) {
  test(`replace ${JSON.stringify(latex)}`, () => {
    assert.equal(replace(latex), unicode);
    assert.equal(replace(latex, { shortcuts: true }), unicode);
  });
}

const casesWithoutShortcuts: [latex: string, unicode: string][] = JSON.parse(
  readFileSync(new URL('cases_without_shortcuts.json', import.meta.url), 'utf8'),
);

for (const [latex, unicode] of casesWithoutShortcuts) {
  test(`replace ${JSON.stringify(latex)} without shortcuts`, () => {
    assert.equal(replace(latex, { shortcuts: false }), unicode);
  });
}

// Input that is made to take long or to nest deeply is converted in linear time.
// Before this was guaranteed, the first of these cases would not finish.
const hostile: [name: string, parts: [text: string, count: number][], unchanged: boolean][] = JSON.parse(
  readFileSync(new URL('hostile.json', import.meta.url), 'utf8'),
);

for (const [name, parts, unchanged] of hostile) {
  for (const shortcuts of [true, false]) {
    test(`replace ${name} ${shortcuts ? 'with' : 'without'} shortcuts`, { timeout: 30_000 }, () => {
      const latex = parts.map(([text, count]) => text.repeat(count)).join('');
      const unicode = replace(latex, { shortcuts });
      if (unchanged) assert.equal(unicode, latex);
    });
  }
}

test('replace leaves what is nested too deeply as it was typed', () => {
  assert.equal(replace(`${'_{'.repeat(40)}\\alpha${'}'.repeat(40)}`), `${'_{'.repeat(40)}α${'}'.repeat(40)}`);
  assert.equal(replace(`${'_{'.repeat(60)}\\alpha${'}'.repeat(60)}`), `${'_{'.repeat(60)}\\alpha${'}'.repeat(60)}`);
});
