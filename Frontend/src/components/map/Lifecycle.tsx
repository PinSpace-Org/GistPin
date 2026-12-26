'use client';
import { useState } from 'react';
import { api, explorer, Pin } from './data';
export function Lifecycle({
  pin,
  wallet,
  onChange,
}: {
  pin: Pin;
  wallet: string;
  onChange: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'edit' | 'correct' | 'resolve' | ''>('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const guestKey =
    typeof window === 'undefined' ? null : localStorage.getItem('gistpin:owner:' + pin.id);
  const canEdit = !!pin.author ? wallet === pin.author : !!guestKey;
  async function submit() {
    if (!mode || busy) return;
    setBusy(true);
    setError('');
    const requestId = crypto.randomUUID();
    try {
      let result = await api<{ tx?: string; xdr?: string; token?: string }>('posts', {
        root: pin.id,
        previous: pin.hash,
        action: mode,
        text,
        author: pin.author,
        ownerKey: guestKey,
        requestId,
      });
      if (result.xdr) {
        const { signTransaction } = await import('@stellar/freighter-api');
        const signed = await signTransaction(result.xdr, {
          networkPassphrase: 'Test SDF Network ; September 2015',
          address: wallet,
        });
        if (!signed.signedTxXdr) throw Error('Wallet signature cancelled.');
        result = await api('posts', { signed: signed.signedTxXdr, token: result.token, requestId });
      }
      if (!result.tx) throw Error('No transaction returned.');
      for (let i = 0; i < 18; i++) {
        const status = await api<{ pending?: boolean; failed?: boolean; unknown?: boolean }>(
          'status/' + result.tx,
        );
        if (status.failed) throw Error('Stellar did not record this update. Please try again.');
        if (status.unknown) throw Error('Check the transaction before retrying.');
        if (!status.pending) {
          await onChange();
          setMode('');
          return;
        }
        await new Promise((r) => setTimeout(r, 1800));
      }
      throw Error('Confirmation is pending. Use the transaction link to check again.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update pin.');
    } finally {
      setBusy(false);
    }
  }
  const open = canEdit && !pin.resolved && pin.expires > Date.now() / 1000;
  if (!open && !pin.resolved && !pin.history?.length && !error) return null;
  return (
    <section className="lifecycle">
      {pin.resolved && (
        <p className="expiredNote">Resolved by the author. Original pin preserved.</p>
      )}
      {!!pin.history?.length && (
        <details>
          <summary>Revision history · {pin.history.length}</summary>
          {pin.history.map((h) => (
            <p key={h.id}>
              {h.action === 'correct' ? 'Correction' : h.action === 'edit' ? 'Edit' : 'Original'} ·{' '}
              {h.text}{' '}
              <a href={explorer(h.tx)} target="_blank" rel="noreferrer">
                Testnet receipt ↗
              </a>
            </p>
          ))}
        </details>
      )}
      {open && (
        <>
          <div className="actions">
            {(['edit', 'correct', 'resolve'] as const).map((k) => (
              <button
                className="outline"
                key={k}
                onClick={() => {
                  setMode(k);
                  setText(k === 'edit' ? pin.text : '');
                }}
              >
                {k === 'edit' ? 'Edit' : k === 'correct' ? 'Correct' : 'Resolve'}
              </button>
            ))}
          </div>
          {mode && (
            <>
              <label>
                What changed?
                <textarea
                  value={text}
                  maxLength={280}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={
                    mode === 'resolve' ? 'What is resolved?' : 'Write the updated wording'
                  }
                />
              </label>
              <small>This creates a new public Stellar Testnet receipt.</small>
              <button className="primary" disabled={busy || !text.trim()} onClick={submit}>
                {busy ? 'Confirming…' : 'Publish ' + mode}
              </button>
              <button className="link" onClick={() => setMode('')}>
                Cancel
              </button>
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
