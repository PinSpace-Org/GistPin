const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { Keypair } = require('./sdk.cjs');
const chain = require('./chain.cjs');
const { makeApp } = require('./index.cjs');

const author = Keypair.random().publicKey();
const input = { category: 'Safety', text: 'Test', lat: 1, lon: 1, ttl: 900, author };
function setup(t, message) {
  const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'gistpin-wallet-'));
  const original = chain.server.getAccount;
  chain.server.getAccount = async () => {
    throw Error(message);
  };
  t.after(() => {
    chain.server.getAccount = original;
    rmSync(dir, { recursive: true, force: true });
  });
  return request(makeApp(path.join(dir, 'db.sqlite')));
}
test('an unfunded wallet is told to add test XLM', async (t) => {
  const res = await setup(t, 'Account not found: ' + author)
    .post('/api/posts')
    .send(input);
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'unfunded');
  assert.match(res.body.error, /no test XLM/);
});
test('a Testnet outage is not blamed on the wallet', async (t) => {
  const res = await setup(t, 'socket hang up').post('/api/posts').send(input);
  assert.equal(res.status, 502);
  assert.equal(res.body.code, undefined);
  assert.match(res.body.error, /didn’t respond/);
});
