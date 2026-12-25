// Public read only. No signer, account or environment file required.
const { rpc, contract } = require('@stellar/stellar-sdk');

async function main() {
  const id = process.argv[2] || 'CCOVX5S3SYHVKUKM3NUXLH6COIYLV5BL3XD6HPFLLR4VLQEQGINJMDRV';
  const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 15000 });
  const wasm = await server.getContractWasmByContractId(id);
  const spec = await contract.Spec.fromWasm(wasm);
  console.log('Stellar Testnet', id);
  for (const fn of spec.funcs()) {
    console.log(String(fn.name()), fn.inputs().map(input => String(input.name())).join(', '));
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
