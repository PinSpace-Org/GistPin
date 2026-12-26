const { test } = require('node:test');
const assert = require('node:assert/strict');
const { owner, revision, collect } = require('./lifecycle.cjs');
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const prior = {
  id: '12',
  hash: 'a'.repeat(64),
  author: null,
  cell: 's14mhg',
  kind: 'update',
  category: 'Transit',
  text: 'Bus moved',
  expires: Date.now() / 1000 + 3600,
  created: 100,
  tx: 'x',
};
test('a guest key is needed to revise, the prior hash guards races, and resolution closes the pin', () => {
  const key = 'd584e791-e3bf-4b7d-a2e5-0bb774c60593',
    credential = owner(key);
  assert.throws(() =>
    revision(
      { previous: prior.hash, action: 'correct', text: 'New stop' },
      prior,
      credential,
      check,
    ),
  );
  assert.throws(() =>
    revision(
      { ownerKey: key, previous: 'wrong', action: 'correct', text: 'New stop' },
      prior,
      credential,
      check,
    ),
  );
  const change = revision(
    { ownerKey: key, previous: prior.hash, action: 'resolve', text: 'Bus is back' },
    prior,
    credential,
    check,
  );
  assert.equal(change.root, prior.id);
  const rows = collect([
    prior,
    { ...change, id: '13', hash: 'b'.repeat(64), tx: 'y', created: 200, expires: prior.expires },
  ]);
  assert.equal(rows[0].id, '12');
  assert.equal(rows[0].receiptId, '13');
  assert.equal(rows[0].resolved, true);
  assert.equal(rows[0].history[0].text, 'Bus moved');
  assert.throws(() =>
    revision(
      { ownerKey: key, previous: rows[0].hash, action: 'edit', text: 'X' },
      rows[0],
      credential,
      check,
    ),
  );
});
