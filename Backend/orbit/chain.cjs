const {
  rpc,
  Keypair,
  Contract,
  Networks,
  TransactionBuilder,
  Address,
  nativeToScVal: sc,
  scValToNative: native,
  xdr,
} = require('./sdk.cjs');
const { createHash } = require('node:crypto');

const networkPassphrase = Networks.TESTNET;
const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 18000 });
const registry = new Contract('CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV');
const u64 = (n) => sc(BigInt(n), { type: 'u64' });
const digest = ({ cell, category, text, kind, root, previous, action }) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        root
          ? ['gistpin:v3', root, previous, action, kind, cell, category, text]
          : kind
            ? ['gistpin:v2', kind, cell, category, text]
            : ['gistpin:v1', cell, category, text],
      ),
    )
    .digest('hex');
let guest;
async function account() {
  if (!guest) {
    const pair = Keypair.random();
    await server.fundAddress(pair.publicKey());
    guest = pair;
  }
  return guest;
}
async function prepare(pin, signer) {
  const owner = signer || (await account());
  const source = await server.getAccount(owner.publicKey());
  const op = registry.call(
    'post_gist',
    signer ? sc(Address.fromString(signer.publicKey())) : sc(null),
    sc(pin.cell),
    sc(digest(pin)),
    u64(pin.ttl),
  );
  const tx = new TransactionBuilder(source, { networkPassphrase, fee: '10000' })
    .addOperation(op)
    .setTimeout(180)
    .build();
  const ready = await server.prepareTransaction(tx);
  if (!signer) ready.sign(owner);
  return ready;
}
async function read(id) {
  // A read simulation needs a valid source but never consumes its sequence.
  const { Account } = require('./sdk.cjs');
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), {
    networkPassphrase,
    fee: '10000',
  })
    .addOperation(registry.call('get_gist', u64(id)))
    .setTimeout(60)
    .build();
  const result = await server.simulateTransaction(tx);
  if (!result.result) throw Error(result.error || 'No simulation result');
  const g = native(result.result.retval);
  if (!g) throw Error('Record unavailable');
  return {
    id: String(g.gist_id),
    cell: g.location_cell,
    hash: g.content_hash,
    author: g.author || null,
    created: Number(g.created_at),
    expires: Number(g.expires_at),
    hidden: g.hidden,
  };
}
async function receipt(hash) {
  const tx = await server.getTransaction(hash);
  if (tx.status === 'NOT_FOUND') return null;
  if (tx.status !== 'SUCCESS') throw Error('Transaction failed');
  const val = tx.returnValue;
  const id = val.switch() === xdr.ScValType.scvU64() ? native(val) : null;
  if (!id) throw Error('No gist ID');
  return String(id);
}
module.exports = { server, registry, prepare, read, digest, receipt, networkPassphrase };
