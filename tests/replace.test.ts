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
  });
}
