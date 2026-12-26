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
  SorobanDataBuilder,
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
// Each guest signer has one transaction in flight, so two guests never share a sequence number.
const IN_FLIGHT = 180000;
const guests = [];
async function account() {
  let guest = guests.find((g) => g.busyUntil < Date.now());
  if (!guest) {
    guest = { pair: Keypair.random(), busyUntil: Infinity, tx: null };
    await server.fundAddress(guest.pair.publicKey());
    guests.push(guest);
  }
  guest.busyUntil = Date.now() + IN_FLIGHT;
  return guest;
}
// A settled transaction frees its signer for the next guest.
function release(tx) {
  const guest = guests.find((g) => g.tx === tx);
  if (guest) guest.busyUntil = 0;
}
// The registry numbers pins in sequence and a transaction may only touch storage it declared.
// If another post lands first, the simulated Gist(n) is taken and the call traps. Declaring the
// next few slots as well lets posts that share a ledger all succeed.
const SPARE_SLOTS = 10;
const SPARE_BYTES = SPARE_SLOTS * 400;
const SPARE_INSTRUCTIONS = 5000000;
const SPARE_FEE = 500000n;
function reserveSlots(tx) {
  const data = new SorobanDataBuilder(tx.toEnvelope().v1().tx().ext().sorobanData());
  const slots = data.getReadWrite();
  const slot = slots.find(
    (k) =>
      k.switch().name === 'contractData' &&
      k.contractData().key().switch().name === 'scvVec' &&
      native(k.contractData().key())[0] === 'Gist',
  );
  if (!slot) return tx;
  const entry = slot.contractData();
  const next = native(entry.key())[1];
  const spares = Array.from({ length: SPARE_SLOTS }, (_, i) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: entry.contract(),
        key: xdr.ScVal.scvVec([entry.key().vec()[0], u64(next + BigInt(i + 1))]),
        durability: entry.durability(),
      }),
    ),
  );
  const built = data.build();
  const resources = built.resources();
  data
    .setReadWrite([...slots, ...spares])
    // A slot filled by an earlier post still counts toward this transaction's limits, and the
    // cell index grows with it. Budget for every spare slot being taken.
    .setResources(
      resources.instructions() + SPARE_INSTRUCTIONS,
      resources.diskReadBytes() + SPARE_BYTES,
      resources.writeBytes() + SPARE_BYTES,
    )
    .setResourceFee(built.resourceFee().toBigInt() + SPARE_FEE);
  return TransactionBuilder.cloneFrom(tx, {
    fee: String(BigInt(tx.fee) + SPARE_FEE),
    networkPassphrase,
    sorobanData: data.build(),
  }).build();
}
// An account only exists on Testnet once it has been funded.
async function load(publicKey) {
  try {
    return await server.getAccount(publicKey);
  } catch (err) {
    if (!/Account not found/i.test(err.message)) throw err;
    throw Object.assign(
      Error('This wallet has no test XLM yet. Fund it for free, then publish again.'),
      { status: 400, code: 'unfunded' },
    );
  }
}
async function prepare(pin, signer) {
  const guest = signer ? null : await account();
  const owner = signer || guest.pair;
  const source = await (signer ? load(owner.publicKey()) : server.getAccount(owner.publicKey()));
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
  let ready;
  try {
    ready = reserveSlots(await server.prepareTransaction(tx));
  } catch (err) {
    if (guest) guest.busyUntil = 0;
    // GistError::CooldownActive in contracts/src/lib.rs.
    if (/Error\(Contract, #3\)/.test(err.message))
      throw Object.assign(
        Error('This wallet posted here less than a minute ago. Wait a moment and try again.'),
        { status: 400 },
      );
    throw err;
  }
  if (guest) {
    ready.sign(owner);
    guest.tx = ready.hash().toString('hex');
  }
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
module.exports = {
  load,
  reserveSlots,
  server,
  registry,
  prepare,
  release,
  read,
  digest,
  receipt,
  networkPassphrase,
};
