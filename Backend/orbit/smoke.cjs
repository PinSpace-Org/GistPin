const { server, prepare, read, receipt, digest } = require('./chain.cjs');
const assert = require('node:assert/strict');
(async () => {
  const pin = {
    cell: 's14mhk',
    category: 'Transit',
    text: 'GistPin synthetic Testnet check. No real incident.',
    ttl: 600,
  };
  const tx = await prepare(pin);
  const sent = await server.sendTransaction(tx);
  console.log(sent.status, sent.hash);
  for (let i = 0; i < 18; i++) {
    await new Promise((ok) => setTimeout(ok, 1800));
    const id = await receipt(sent.hash);
    if (!id) continue;
    const g = await read(id);
    console.log(g);
    assert.equal(g.hash, digest(pin));
    assert.equal(g.cell, pin.cell);
    assert.equal(g.expires - g.created, pin.ttl);
    return;
  }
  throw Error('Confirmation pending');
})().catch((e) => {
  console.error(e.message, e.response?.status, e.cause?.message);
  process.exitCode = 1;
});
