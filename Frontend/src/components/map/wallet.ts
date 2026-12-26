import { api } from './data';

const networkPassphrase = 'Test SDF Network ; September 2015';

// The wallet has its own network setting, which a site can read but not change.
async function requireTestnet() {
  const { getNetwork } = await import('@stellar/freighter-api');
  const network = await getNetwork();
  if (network.networkPassphrase !== networkPassphrase)
    throw Error(
      `GistPin runs on Testnet, but your wallet is on ${network.network === 'PUBLIC' ? 'Mainnet' : 'another network'}. Switch it to Test Net in your wallet, then try again.`,
    );
}
export async function connectWallet() {
  const { isConnected, requestAccess } = await import('@stellar/freighter-api');
  if (!(await isConnected()).isConnected)
    throw Error('Install Varial / Freighter and select Stellar Testnet to sign.');
  const { address } = await requestAccess();
  if (!address) throw Error('Wallet access was declined.');
  await requireTestnet();
  return address;
}
export async function sign(xdr: string, address: string) {
  const { signTransaction } = await import('@stellar/freighter-api');
  await requireTestnet();
  const { signedTxXdr } = await signTransaction(xdr, { networkPassphrase, address });
  if (!signedTxXdr) throw Error('You didn’t approve it in your wallet.');
  return signedTxXdr;
}
export async function fund(address: string) {
  const res = await fetch('https://friendbot.stellar.org/?addr=' + encodeURIComponent(address), {
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (!res?.ok)
    throw Error('Free test XLM isn’t available right now. Try again, or fund it in your wallet.');
}
type Sent = { tx: string; xdr?: string; token?: string };
// Asks the index for a transaction, has the wallet sign it when there is an author, and sends it.
export async function publish(
  body: Record<string, unknown> & { requestId: string },
  author: string | null | undefined,
  step: (name: Step) => void,
) {
  let sending = !author;
  try {
    step(author ? 'Prepare the transaction' : 'Send to Stellar');
    const draft = await api<Sent>('posts', { ...body, author });
    if (!draft.xdr || !author) return draft.tx;
    step('Approve in your wallet');
    const signed = await sign(draft.xdr, author);
    step('Send to Stellar');
    sending = true;
    return (await api<Sent>('posts', { signed, token: draft.token, requestId: body.requestId })).tx;
  } catch (e) {
    const err = e instanceof Error ? e : Error('Please try again.');
    // A rejected request (400) or one that never left the browser cannot have published anything.
    const safe = !sending || (err as { status?: number }).status === 400;
    err.message = (safe ? 'Nothing was published. ' : 'Not confirmed yet. ') + err.message;
    throw err;
  }
}
export type Step =
  | 'Connect your wallet'
  | 'Prepare the transaction'
  | 'Approve in your wallet'
  | 'Send to Stellar'
  | 'Wait for confirmation'
  | 'Add free test XLM';
export type Work = { title: string; steps: Step[]; at: number };
export function startWork(title: string, signed: boolean, connected = true): Work {
  const steps: Step[] = signed
    ? [
        ...(connected ? [] : (['Connect your wallet'] as const)),
        'Prepare the transaction',
        'Approve in your wallet',
        'Send to Stellar',
        'Wait for confirmation',
      ]
    : ['Send to Stellar', 'Wait for confirmation'];
  return { title, steps, at: 0 };
}
export const toStep = (work: Work | null, name: Step) =>
  work && { ...work, at: Math.max(0, work.steps.indexOf(name)) };
