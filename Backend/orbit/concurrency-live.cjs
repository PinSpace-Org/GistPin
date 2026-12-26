// Opt-in. Five guests post at the same moment. Every one must get its own Testnet pin.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const api = require('supertest')(require('./index.cjs').makeApp(':memory:'));
async function publish(n) {
  const sent = await api
    .post('/api/posts')
    .send({
      kind: 'update',
      category: 'Community',
      text: 'GistPin synthetic concurrency test ' + n,
      lat: 0.123,
      lon: -20.234,
      ttl: 900,
      ownerKey: randomUUID(),
      requestId: randomUUID(),
    })
    .expect(200);
  for (let i = 0; i < 28; i++) {
    const { body } = await api.get('/api/status/' + sent.body.tx).expect(200);
    if (!body.pending) return { ...body, resent: body.tx !== sent.body.tx };
    await new Promise((ok) => setTimeout(ok, 1800));
  }
  throw Error('Timeout');
}
(async () => {
  const pins = await Promise.all([1, 2, 3, 4, 5].map(publish));
  for (const p of pins) console.log(p.id, p.tx, p.resent ? 'resent' : 'first attempt');
  assert.equal(new Set(pins.map((p) => p.id)).size, 5);
  assert.ok(pins.every((p) => p.id));
  console.log('PASS five simultaneous guest pins');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
