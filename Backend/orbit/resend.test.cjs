const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { DatabaseSync } = require('node:sqlite');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const chain = require('./chain.cjs');
const { makeApp } = require('./index.cjs');

const input = { category: 'Transit', kind: 'update', text: 'Bus moved', lat: 1, lon: 1, ttl: 900 };
function setup(t, failures) {
  const real = { ...chain };
  const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'gistpin-resend-'));
  const send = chain.server.sendTransaction;
  t.after(() => {
    Object.assign(chain, real);
    chain.server.sendTransaction = send;
    rmSync(dir, { recursive: true, force: true });
  });
  let count = 0,
    pin;
  const hashOf = (n) => String(n).padStart(64, '0');
  chain.prepare = async (p) => {
    pin = p;
    const hash = hashOf(++count);
    return { hash: () => Buffer.from(hash, 'hex') };
  };
  chain.server.sendTransaction = async () => ({ status: 'PENDING' });
  chain.receipt = async (tx) => {
    if (Number(tx) <= failures) throw Error('Transaction failed');
    return '77';
  };
  chain.read = async () => ({
    id: '77',
    cell: pin.cell,
    hash: chain.digest(pin),
    author: null,
    created: 1000,
    expires: 1900,
    hidden: false,
  });
  const file = path.join(dir, 'db.sqlite');
  return { api: request(makeApp(file)), file, sent: () => count };
}
test('a guest post that lost its slot is resent and found from the first transaction', async (t) => {
  const { api, sent } = setup(t, 1);
  const requestId = randomUUID();
  const { tx } = (
    await api
      .post('/api/posts')
      .send({ ...input, requestId })
      .expect(200)
  ).body;
  const again = (await api.get('/api/status/' + tx).expect(200)).body;
  assert.equal(again.pending, true);
  assert.notEqual(again.tx, tx);
  assert.equal((await api.get('/api/status/' + tx).expect(200)).body.id, '77');
  assert.equal((await api.get('/api/recover/' + requestId).expect(200)).body.tx, again.tx);
  assert.equal(sent(), 2);
});
test('simultaneous status checks resend only once', async (t) => {
  const { api, sent } = setup(t, 1);
  const { tx } = (await api.post('/api/posts').send(input).expect(200)).body;
  await Promise.all([1, 2, 3].map(() => api.get('/api/status/' + tx).expect(200)));
  assert.equal(sent(), 2);
});
test('resending stops after five attempts', async (t) => {
  const { api, file, sent } = setup(t, Infinity);
  const { tx } = (await api.post('/api/posts').send(input).expect(200)).body;
  let result;
  for (let i = 0; i < 10 && !result?.failed; i++)
    result = (await api.get('/api/status/' + tx).expect(200)).body;
  assert.equal(result.failed, true);
  assert.equal(sent(), 5);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare("SELECT count(*) AS n FROM posts WHERE state='pending'").get().n, 0);
  db.close();
});
