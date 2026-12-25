// Synthetic point in the Atlantic, never uses a device or personal wallet.
const assert = require('node:assert/strict');
const api = require('supertest')(require('./index.cjs').makeApp(':memory:'));
(async () => {
  const data = {
    lat: 0.1234567,
    lon: -20.2345678,
    category: 'Community',
    text: 'Synthetic precision check. No real event.',
    ttl: 900,
    placement: 'picked',
  };
  await api.post('/api/posts').send(data).expect(400);
  const {
    body: { tx },
  } = await api
    .post('/api/posts')
    .send({ ...data, sharePrecise: true })
    .expect(200);
  console.log(tx);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1800));
    const { body: p } = await api.get('/api/status/' + tx).expect(200);
    if (p.pending) continue;
    assert.equal(p.cell.length, 11);
    const error = Math.hypot(p.lat - data.lat, p.lon - data.lon) * 111320;
    assert.ok(error < 0.12);
    assert.equal((await api.get('/api/check/' + p.id)).body.matches, true);
    console.log('Verified', p.id, 'offset in metres', error);
    return;
  }
  throw Error('Still pending');
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
