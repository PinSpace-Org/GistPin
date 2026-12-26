'use client';
import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
type Flag = { pin: string; reason: string; state: string; created: number; text?: string };
type Study = { choice: string; elapsed: number; confidence: number; note: string };
export default function Review() {
  const [key, setKey] = useState('');
  const [flags, setFlags] = useState<Flag[]>([]);
  const [study, setStudy] = useState<Study[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  async function request(id?: string, state?: string) {
    setBusy(id ? id + state : 'load');
    try {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: key },
        body: JSON.stringify({ id, state }),
      });
      if (!res.ok)
        throw Error(res.status === 403 ? 'Reviewer key was rejected.' : 'Review is unavailable.');
      const data = await res.json();
      setFlags(data.reports);
      setStudy(data.study);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load review.');
    } finally {
      setBusy('');
    }
  }
  return (
    <main className="study">
      <Link href="/">← GistPin</Link>
      <h1>Review queue</h1>
      <p>
        Review public reports. Hiding a pin removes it from the app and keeps its Stellar receipt
        public.
      </p>
      <label>
        Reviewer key{' '}
        <input
          aria-label="Reviewer key"
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <button className="studySubmit" disabled={!key || !!busy} onClick={() => request()}>
        {busy === 'load' && <LoaderCircle className="spin" size={18} />}
        {busy === 'load' ? 'Loading…' : 'Load reports'}
      </button>
      {error && <p role="alert">{error}</p>}
      {flags.map((f) => (
        <article key={f.pin} className="reviewItem">
          <h2>
            Pin #{f.pin} · {f.state}
          </h2>
          <p>{f.text || 'Wording unavailable'}</p>
          <p>Reason · {f.reason}</p>
          <Link href={'/map?pin=' + f.pin}>Inspect pin</Link>
          <div className="actions">
            <button disabled={!!busy} onClick={() => request(f.pin, 'hidden')}>
              {busy === f.pin + 'hidden' ? 'Hiding…' : 'Hide'}
            </button>
            <button disabled={!!busy} onClick={() => request(f.pin, 'dismissed')}>
              {busy === f.pin + 'dismissed' ? 'Dismissing…' : 'Dismiss'}
            </button>
          </div>
        </article>
      ))}
      <h2>Study responses · {study.length}</h2>
      <p>No results are assumed until a person submits feedback.</p>
      {study.map((s, i) => (
        <p key={i}>
          {s.choice} · {s.confidence}/5 confidence · {Math.round(s.elapsed / 1000)} sec{' '}
          {s.note && '· ' + s.note}
        </p>
      ))}
    </main>
  );
}
