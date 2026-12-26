'use client';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { api, explorer, Pin } from './data';
import { publish, startWork, toStep, type Step, type Work } from './wallet';

const names = {
  edit: { title: 'Publishing your edit', done: 'Edit confirmed on Stellar.' },
  correct: { title: 'Publishing your correction', done: 'Correction confirmed on Stellar.' },
  resolve: { title: 'Resolving your pin', done: 'Pin resolved on Stellar.' },
};
export function Lifecycle({
  pin,
  wallet,
  blocked,
  setWork,
  onChange,
}: {
  pin: Pin;
  wallet: string;
  blocked: boolean;
  setWork: Dispatch<SetStateAction<Work | null>>;
  onChange: (message: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'edit' | 'correct' | 'resolve' | ''>('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const guestKey =
    typeof window === 'undefined' ? null : localStorage.getItem('gistpin:owner:' + pin.id);
  const canEdit = !!pin.author ? wallet === pin.author : !!guestKey;
  async function submit() {
    if (!mode || blocked) return;
    setWork(startWork(names[mode].title, !!pin.author));
    setError('');
    const step = (name: Step) => setWork((w) => toStep(w, name));
    try {
      const tx = await publish(
        {
          root: pin.id,
          previous: pin.hash,
          action: mode,
          text,
          ownerKey: guestKey,
          requestId: crypto.randomUUID(),
        },
        pin.author,
        step,
      );
      if (!tx) throw Error('No transaction returned.');
      step('Wait for confirmation');
      for (let i = 0; i < 18; i++) {
        const status = await api<{ pending?: boolean; failed?: boolean; unknown?: boolean }>(
          'status/' + tx,
        );
        if (status.failed) throw Error('Stellar did not record this update. Please try again.');
        if (status.unknown) throw Error('Check the transaction before retrying.');
        if (!status.pending) {
          await onChange(names[mode].done);
          setMode('');
          return;
        }
        await new Promise((r) => setTimeout(r, 1800));
      }
      throw Error('Testnet hasn’t confirmed this yet. Wait a minute, then reload before retrying.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update pin.');
    } finally {
      setWork(null);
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
                disabled={blocked}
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
              <button className="primary" disabled={blocked || !text.trim()} onClick={submit}>
                {blocked && <LoaderCircle className="spin" size={16} />}
                {blocked ? 'Publishing…' : 'Publish ' + mode}
              </button>
              <button className="link" disabled={blocked} onClick={() => setMode('')}>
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
