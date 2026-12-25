const { Asset, Operation, TransactionBuilder, Keypair, Memo } = require('@stellar/stellar-sdk');
const { server, networkPassphrase, read } = require('./chain.cjs');
const { randomUUID } = require('node:crypto');

// A tip spends only the sender's Testnet XLM. No relayer signature or secret.
function installTips(app, find, verify, requireInput) {
  const pending = new Map();
  app.post('/api/tips', async (req, res) => {
    const { token, signed, id, from } = req.body;
    for (const [k, d] of pending) if (d.until < Date.now()) pending.delete(k);
    if (signed) {
      const d = pending.get(token);
      requireInput(d, 'Tip request expired.');
      const tx = TransactionBuilder.fromXDR(signed, networkPassphrase);
      requireInput(
        tx.hash().equals(d.hash) &&
          tx.signatures.some((s) => d.signer.verify(tx.hash(), s.signature())),
        'Signature mismatch.',
      );
      pending.delete(token);
      const result = await server.sendTransaction(tx);
      requireInput(['PENDING', 'DUPLICATE'].includes(result.status), 'Testnet rejected the tip.');
      return res.json({ tx: result.hash });
    }
    const p = find(id);
    requireInput(p?.author && p.author !== from, 'Choose a signed post from another wallet.');
    const g = await read(p.id);
    requireInput(
      verify(p, g) && !g.hidden && g.expires > Date.now() / 1000 + 30,
      'Pin expired or unverified.',
    );
    const signer = Keypair.fromPublicKey(from);
    const tx = new TransactionBuilder(await server.getAccount(from), {
      networkPassphrase,
      fee: '1000',
    })
      .addOperation(
        Operation.payment({ destination: g.author, amount: '0.1', asset: Asset.native() }),
      )
      .addMemo(Memo.text('GistPin #' + p.id))
      .setTimeout(Math.min(120, g.expires - Math.floor(Date.now() / 1000)))
      .build();
    const key = randomUUID();
    pending.set(key, { hash: tx.hash(), signer, until: Date.now() + 120000 });
    res.json({ token: key, xdr: tx.toXDR(), to: g.author });
  });
  app.get('/api/tips/:tx', async (req, res) => {
    requireInput(/^[a-f0-9]{64}$/.test(req.params.tx));
    const { status } = await server.getTransaction(req.params.tx);
    res.json({ status });
  });
}
module.exports = installTips;
