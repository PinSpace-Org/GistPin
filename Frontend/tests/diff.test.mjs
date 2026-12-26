import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes } from '../src/components/check/diff.ts';
const marked = (a, b) =>
  changes(a, b)
    .filter((p) => p.changed)
    .map((p) => p.text);
test('marks only the words that differ', () => {
  assert.deepEqual(marked('bus on Harbour Road now', 'bus on Station Road now'), ['Harbour']);
  assert.deepEqual(marked('bus on Station Road', 'bus on Station Road'), []);
  assert.deepEqual(marked('closed until further notice', 'closed'), ['until', 'further', 'notice']);
  assert.equal(changes('a b c', 'x').length, 3);
});
