'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
export default function Study() {
  const [start] = useState(() => Date.now());
  const [choice, setChoice] = useState('');
  const [confidence, setConfidence] = useState(3);
  const [note, setNote] = useState('');
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  async function send() {
    setSending(true);
    try {
      const response = await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          choice,
          confidence,
          note,
          consent,
          elapsed: Date.now() - start,
        }),
      });
      if (!response.ok) throw Error('Could not save your feedback.');
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again.');
    } finally {
      setSending(false);
    }
  }
  return (
    <main className="study">
      <Link href="/">
        <Image src="/gistpin.svg" width={140} height={37} alt="GistPin" />
      </Link>
      <h1>Would you take the longer walk?</h1>
      <p>
        A forwarded note says the library entrance moved to Market Street. A second note says it
        remains at the usual entrance. You’re two streets away.
      </p>
      <p>
        Imagine checking each note’s date and original wording on GistPin. Which entrance would you
        try first?
      </p>
      {!done ? (
        <>
          <div className="choices">
            {['market', 'library', 'unsure'].map((k) => (
              <button className={choice === k ? 'on' : ''} key={k} onClick={() => setChoice(k)}>
                {k === 'market'
                  ? 'Market Street'
                  : k === 'library'
                    ? 'Usual library entrance'
                    : 'I would check elsewhere'}
              </button>
            ))}
          </div>
          <label>
            How confident are you?{' '}
            <input
              type="range"
              min="1"
              max="5"
              value={confidence}
              onChange={(e) => setConfidence(Number(e.target.value))}
            />{' '}
            {confidence}/5
          </label>
          <label>
            What would help you decide?{' '}
            <textarea value={note} maxLength={240} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />{' '}
            I agree to share this anonymous answer for product research.
          </label>
          <button className="studySubmit" disabled={!choice || !consent || sending} onClick={send}>
            {sending && <LoaderCircle className="spin" size={18} />}
            {sending ? 'Sending…' : 'Send feedback'}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <p role="status">Thank you. Your feedback has been recorded.</p>
      )}
      <p className="muted">
        This is a scenario, with no real entrance or current incident. No location or wallet address
        is collected.
      </p>
    </main>
  );
}
