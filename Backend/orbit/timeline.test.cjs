const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { makeApp, parse } = require('./index.cjs');
const { digest } = require('./chain.cjs');
const request = require('supertest');
test('longer lifetimes and question type are validated and bound to the digest', () => {
  const base = { category: 'Community', lat: 0, lon: 0, text: 'Local news', kind: 'update' };
  for (const ttl of [259200, 604800]) {
    const p = parse({ ...base, ttl });
    assert.equal(p.ttl, ttl);
    assert.notEqual(digest(p), digest({ ...p, kind: 'question' }));
  }
  assert.throws(() => parse({ ...base, ttl: 604801 }));
  assert.throws(() => parse({ ...base, kind: 'other', ttl: 86400 }));
});
test('expired questions accept answers for seven days, off the active map', async (t) => {
  const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'gistpin-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'fixture.sqlite');
  const api = request(makeApp(file));
  const db = new DatabaseSync(file),
    now = Math.floor(Date.now() / 1000);
  const insert = (p) =>
    db
      .prepare("INSERT INTO posts VALUES(?,?,?,?,'ok')")
      .run('tx' + p.id, p.id, JSON.stringify(p), now);
  const legacy = {
    id: '41',
    text: 'Where can I work? A quiet place would be ideal.',
    created: now - 3600,
    expires: now - 1800,
  };
  insert(legacy);
  insert({ ...legacy, id: '42', kind: 'update', author: 'wallet' });
  insert({ ...legacy, id: '43', kind: 'question', created: now - 700000 });
  db.close();
  assert.deepEqual((await api.get('/api/posts')).body, []);
  await api.post('/api/thread/41').send({ text: ' ' }).expect(400);
  await api.post('/api/thread/41').send({ text: 'The library has desks.' }).expect(200);
  await api.post('/api/thread/42').send({ text: 'late' }).expect(400);
  await api.post('/api/thread/43').send({ text: 'late' }).expect(400);
  assert.equal((await api.get('/api/thread/41')).body.items[0].body, 'The library has desks.');
  const timeline = (
    await request(makeApp(file))
      .post('/api/timeline')
      .send({ ids: ['41'], wallet: 'wallet' })
      .expect(200)
  ).body;
  assert.equal(timeline.length, 2);
  assert.equal(timeline.find((x) => x.id === '41').replyCount, 1);
  assert.equal((await api.get('/api/posts?pin=41')).body[0].replyCount, 1);
});
