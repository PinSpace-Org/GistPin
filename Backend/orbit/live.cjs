// Explicitly opt in. Creates synthetic Testnet transactions, never uses a real wallet.
const { makeApp } = require('./index.cjs');
const { server, networkPassphrase } = require('./chain.cjs');
const { Keypair, TransactionBuilder } = require('@stellar/stellar-sdk');
const assert = require('node:assert/strict');
const target = process.env.GISTPIN_TEST_URL;
if (target && !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(target))
  throw Error('Expected a Vercel HTTPS test URL');
const api = require('supertest')(
  target || makeApp(':memory:', process.env.GISTPIN_TEST_DATABASE_URL),
);
async function publish(body, wallet) {
  const post = async (data) => {
    const r = await api.post('/api/posts').send(data);
    assert.equal(r.status, 200, r.text);
    return r.body;
  };
  let result = await post({ ...body, author: wallet?.publicKey() });
  if (wallet) {
    const tx = TransactionBuilder.fromXDR(result.xdr, networkPassphrase);
    tx.sign(wallet);
    result = await post({ token: result.token, signed: tx.toXDR() });
  }
  console.log(result.tx);
  for (let i = 0; i < 20; i++) {
    await new Promise((ok) => setTimeout(ok, 1800));
    const r = await api.get('/api/status/' + result.tx);
    assert.equal(r.status, 200, r.text);
    if (!r.body.pending) return r.body;
  }
  throw Error('Timeout');
}
(async () => {
  const wallet = Keypair.random();
  await server.fundAddress(wallet.publicKey());
  const data = {
    category: 'Community',
    text: 'GistPin synthetic integration test • no incident',
    lat: 6.524,
    lon: 3.379,
    ttl: 900,
  };
  const p = await publish(data);
  const check = (await api.get('/api/check/' + p.id)).body;
  assert.equal(check.matches, true);
  const reply = await api
    .post('/api/thread/' + p.id)
    .send({ text: 'Demo reply · verifying this thread.' })
    .expect(200);
  const thread = await api.get('/api/thread/' + p.id).expect(200);
  assert.ok(thread.body.items.some((r) => r.id === reply.body.id));
  const history = await api
    .post('/api/timeline')
    .send({ ids: [p.id] })
    .expect(200);
  assert.equal(history.body[0].replyCount, 1);
  console.log('PASS conversation and timeline', p.id);
  const vote = await publish({ parent: p.id, category: 'Confirm' }, wallet);
  assert.equal(vote.author, wallet.publicKey());
  const signed = await publish({ ...data, lon: 3.408 }, wallet);
  assert.equal(signed.author, wallet.publicKey());
  const list = (await api.get('/api/posts')).body;
  assert.equal(list.find((x) => x.id === p.id).votes[0].id, vote.id);
  const supporter = Keypair.random();
  await server.fundAddress(supporter.publicKey());
  const draft = await api
    .post('/api/tips')
    .send({ from: supporter.publicKey(), id: signed.id })
    .expect(200);
  const payment = TransactionBuilder.fromXDR(draft.body.xdr, networkPassphrase);
  assert.equal(payment.operations[0].destination, wallet.publicKey());
  assert.equal(payment.operations[0].amount, '0.1000000');
  payment.sign(supporter);
  const tip = await api
    .post('/api/tips')
    .send({ token: draft.body.token, signed: payment.toXDR() })
    .expect(200);
  console.log('Testnet tip', tip.body.tx);
  let status;
  for (let i = 0; i < 15; i++) {
    await new Promise((ok) => setTimeout(ok, 1600));
    status = (await api.get('/api/tips/' + tip.body.tx)).body.status;
    if (status !== 'NOT_FOUND') break;
  }
  assert.equal(status, 'SUCCESS');
  const dispute = await publish({ parent: p.id, category: 'Dispute' }, supporter);
  assert.equal(dispute.author, supporter.publicKey());
  console.log('PASS tip and dispute', dispute.id);
  console.log('PASS guest, readback, signed confirmation, signed post', p.id, vote.id, signed.id);
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
