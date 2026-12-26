// Opt-in synthetic end-to-end check. Publishes temporary public Testnet records.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const target = process.env.GISTPIN_TEST_URL;
if (target && !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(target))
  throw Error('Use a Vercel HTTPS test URL.');
const api = require('supertest')(
  target || require('./index.cjs').makeApp(':memory:', process.env.GISTPIN_TEST_DATABASE_URL),
);
const { digest, read } = require('./chain.cjs');
(async () => {
  const key = randomUUID();
  const draft = await api
    .post('/api/posts')
    .send({
      category: 'Transit',
      text: 'Synthetic bus stop notice for GistPin lifecycle verification.',
      lat: 0.123,
      lon: -20.234,
      ttl: 900,
      ownerKey: key,
      requestId: randomUUID(),
    })
    .expect(200);
  let root;
  for (let i = 0; i < 18; i++) {
    const result = (await api.get('/api/status/' + draft.body.tx).expect(200)).body;
    if (!result.pending) {
      root = result;
      break;
    }
    await new Promise((r) => setTimeout(r, 1800));
  }
  assert(root?.id);
  const denied = await api
    .post('/api/posts')
    .send({
      root: root.id,
      previous: root.hash,
      action: 'correct',
      text: 'Wrong key',
      requestId: randomUUID(),
    });
  assert.equal(denied.status, 400);
  const requestId = randomUUID();
  const change = await api
    .post('/api/posts')
    .send({
      root: root.id,
      previous: root.hash,
      action: 'resolve',
      text: 'Synthetic notice resolved after demo.',
      ownerKey: key,
      requestId,
    })
    .expect(200);
  let updated;
  for (let i = 0; i < 18; i++) {
    const result = (await api.get('/api/status/' + change.body.tx).expect(200)).body;
    if (!result.pending) {
      updated = result;
      break;
    }
    await new Promise((r) => setTimeout(r, 1800));
  }
  assert(updated?.resolved);
  assert.equal(updated.id, root.id);
  assert.equal(updated.history.length, 1);
  assert.equal(updated.history[0].tx, root.tx);
  const g = await read(updated.receiptId);
  assert.equal(g.hash, digest(updated));
  assert.equal((await api.get('/api/posts?pin=' + root.id)).body[0].resolved, true);
  assert.equal(
    (await api.get('/api/posts')).body.some((p) => p.id === root.id),
    false,
  );
  const report = await api
    .post('/api/report/' + root.id)
    .send({ reason: 'Spam' })
    .expect(200);
  assert.equal(report.body.reported, true);
  const study = await api
    .post('/api/study')
    .send({
      id: randomUUID(),
      choice: 'unsure',
      elapsed: 12000,
      confidence: 2,
      note: 'I would ask someone nearby.',
      consent: true,
    })
    .expect(200);
  assert.equal(study.body.saved, true);
  console.log(
    'PASS Testnet lifecycle, receipt, history, resolution, reporting and consented study',
    root.id,
    updated.receiptId,
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
