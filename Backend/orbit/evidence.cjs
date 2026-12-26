// Read-only. Original records were deliberately short-lived.
const { read, digest, server, receipt } = require('./chain.cjs');
const assert = require('node:assert/strict');
const { versions } = require('./lifecycle.cjs');
const demo = require('./demo-receipt.json');
const { GeoService } = require('../dist/geo/geo.service');
const geo = new GeoService();
const checks = [
  [
    '7',
    '1705be3283c6dc4773fd825247381414877f6df719d86eae935ae7f5760befd9',
    's14mh9',
    'GistPin browser test • sample community notice, no real event.',
  ],
  [
    '8',
    '7ce249667f2ed7831dc0af4fe7e78199a01b653440e4c2975f64d47c95a13eda',
    geo.encode(6.524, 3.379, 6),
    'GistPin synthetic integration test • no incident',
  ],
  [
    '9',
    'a4b074532f144641ca08f9668a2223628d4e85277f64f68b5fc56091be4dc634',
    geo.encode(6.524, 3.379, 6),
    null,
    'Confirm',
  ],
  [
    '10',
    '94fbbe9e9407ee372865d396292da89d7b79a79cc041a926ffa5787c76a4adb9',
    geo.encode(6.524, 3.408, 6),
    'GistPin synthetic integration test • no incident',
  ],
  [
    '11',
    '98b97289ab8be4b0f7be0a07ed30c0cf4b8f9393f8cd2a822c334d7537cdcae1',
    geo.encode(6.524, 3.379, 6),
    null,
    'Dispute',
  ],
];
(async () => {
  let parent, recipient;
  for (const [id, tx, cell, message, category = 'Community'] of checks) {
    const result = await receipt(tx);
    const g = await read(id);
    if (result) assert.equal(result, id);
    assert.equal(g.id, id);
    assert.equal(g.cell, cell);
    assert.equal(g.hash, digest({ category, cell, text: message || 'GistPin #8 ' + parent }));
    assert.equal(Boolean(g.author), Number(id) > 8);
    if (id === '8') parent = g.hash;
    if (id === '10') recipient = g.author;
    console.log(
      id,
      category,
      'content matches',
      result ? 'transaction matched' : 'transaction outside RPC history',
      g.expires < Date.now() / 1000 ? 'expired' : 'active',
    );
  }
  for (const v of versions(demo)) {
    const g = await read(v.id);
    assert.equal(g.hash, digest(v));
    assert.equal(g.cell, demo.cell);
    const result = await receipt(v.tx);
    if (result) assert.equal(result, v.id);
    console.log(
      v.id,
      v.action === 'correct' ? 'Correction of ' + demo.id : 'Demo pin',
      'content matches',
    );
  }
  const tip = await server.getTransaction(
    '46a6d73f74f9338abf2d11c174313ef3990b30b36f355c4a5ac762b75bebd026',
  );
  if (tip.status === 'NOT_FOUND')
    return console.log('Tip outside RPC history. Inspect the linked receipt.');
  assert.equal(tip.status, 'SUCCESS');
  const { TransactionBuilder } = require('@stellar/stellar-sdk');
  const tx = TransactionBuilder.fromXDR(
    tip.envelopeXdr.toXDR('base64'),
    require('./chain.cjs').networkPassphrase,
  );
  const [op] = tx.operations;
  assert.equal(op.type, 'payment');
  assert.equal(op.destination, recipient);
  assert.ok(op.asset.isNative());
  assert.equal(op.amount, '0.1000000');
  console.log('Tip confirmed • 0.1 test XLM to the author of pin 10');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
