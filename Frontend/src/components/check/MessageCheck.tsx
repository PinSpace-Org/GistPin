'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowUpRight,
  CircleCheck,
  CircleHelp,
  Clock3,
  History,
  LoaderCircle,
  PencilLine,
  ShieldCheck,
} from 'lucide-react';
import { api, explorer, type Topic } from '../map/data';
import { Skeleton } from '../map/Working';
import { changes } from './diff';

type Verdict = 'current' | 'resolved' | 'expired' | 'superseded' | 'altered' | 'unknown';
type Result = {
  verdict: Verdict;
  verified?: boolean;
  matched?: { text: string; tx: string; created: number };
  pin?: {
    id: string;
    text: string;
    category: Topic;
    created: number;
    expires: number;
    resolved: boolean;
    tx: string;
  };
};
// The bundled demo pin was corrected on Testnet, so its first wording is out of date.
const outdated =
  'Demo · Route 14 is boarding on Market Street while the terminal entrance is closed.';
const altered =
  'Demo · Route 14 is boarding on Harbour Road. The Market Street stop closed at noon.';
const verdicts: Record<Verdict, { Icon: typeof Clock3; title: string; detail: string }> = {
  current: {
    Icon: CircleCheck,
    title: 'This is the current wording',
    detail: 'The message matches the author’s latest version and the pin is still active.',
  },
  resolved: {
    Icon: History,
    title: 'The author marked this resolved',
    detail: 'The wording matches, and the author has closed the pin.',
  },
  expired: {
    Icon: Clock3,
    title: 'Right wording, but it has expired',
    detail: 'Nobody altered the message. Its author set it to end, and that time has passed.',
  },
  superseded: {
    Icon: History,
    title: 'Out of date. The author changed this',
    detail: 'This was a real earlier version. The latest wording is below.',
  },
  altered: {
    Icon: PencilLine,
    title: 'Not the original wording',
    detail: 'This is close to a pin but not the same. Differences are highlighted.',
  },
  unknown: {
    Icon: CircleHelp,
    title: 'No matching pin',
    detail: 'GistPin has no record of this message. That doesn’t make it true or false.',
  },
};
const stamp = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function Marked({ text, against }: { text: string; against: string }) {
  return (
    <p className="checkText">
      {changes(text, against).map((part, i) => (
        <span key={i}>{part.changed ? <mark>{part.text}</mark> : part.text} </span>
      ))}
    </p>
  );
}

export function MessageCheck() {
  const [text, setText] = useState('');
  const [checked, setChecked] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function check(message: string) {
    setText(message);
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api<Result>('lookup', { text: message }));
      setChecked(message.replace(/^.*\/map\?pin=\d+.*$/gm, '').trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check this message.');
    } finally {
      setBusy(false);
    }
  }
  const view = result && verdicts[result.verdict];
  const { pin, matched } = result ?? {};
  return (
    <main className="study check">
      <Link href="/" aria-label="GistPin home">
        <Image src="/gistpin.svg" alt="GistPin" width={141} height={37} priority />
      </Link>
      <h1>Got a forwarded message?</h1>
      <p>
        Paste it here. GistPin finds the pin it came from and tells you if the wording was changed,
        corrected by its author, or has run out.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          check(text);
        }}
      >
        <textarea
          aria-label="Forwarded message"
          value={text}
          maxLength={600}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste the whole message"
        />
        <button className="studySubmit" disabled={busy || !text.trim()}>
          {busy ? <LoaderCircle className="spin" size={18} /> : <ShieldCheck size={18} />}
          {busy ? 'Checking Stellar…' : 'Check message'}
        </button>
      </form>
      <div className="checkExamples">
        <span>Try an example</span>
        <button disabled={busy} onClick={() => check(outdated)}>
          An outdated alert
        </button>
        <button disabled={busy} onClick={() => check(altered)}>
          An altered alert
        </button>
      </div>
      <div aria-live="polite">
        {busy && <Skeleton rows={1} label="Checking the message against Stellar" />}
        {error && <p role="alert">{error}</p>}
        {result && view && (
          <section className={'verdict ' + result.verdict}>
            <h2>
              <view.Icon size={24} aria-hidden />
              {view.title}
            </h2>
            <p>{view.detail}</p>
            {pin && matched && (
              <>
                {result.verdict === 'altered' && (
                  <>
                    <h3>The message you pasted</h3>
                    <Marked text={checked} against={matched.text} />
                    <h3>What the author posted</h3>
                    <Marked text={matched.text} against={checked} />
                  </>
                )}
                {matched.text !== pin.text && (
                  <>
                    <h3>Latest from the author · {stamp(pin.created)}</h3>
                    <p className="checkText">{pin.text}</p>
                  </>
                )}
                <p className="checkMeta">
                  {pin.category} · Posted {stamp(matched.created)} ·{' '}
                  {pin.resolved
                    ? 'Resolved'
                    : (pin.expires * 1000 > Date.now() ? 'Active until ' : 'Expired ') +
                      stamp(pin.expires)}
                </p>
                <p className="checkMeta">
                  {result.verified
                    ? 'The author’s wording was just checked against Stellar Testnet.'
                    : 'Warning · the stored wording does not match Stellar Testnet.'}
                </p>
                <div className="checkLinks">
                  <Link href={'/map?pin=' + pin.id}>Open pin #{pin.id}</Link>
                  <a href={explorer(matched.tx)} target="_blank" rel="noreferrer">
                    Stellar receipt <ArrowUpRight size={16} />
                  </a>
                </div>
              </>
            )}
          </section>
        )}
      </div>
      <p className="muted">
        A match proves what was written and when. It can’t prove the event happened. Messages you
        paste are not stored.
      </p>
    </main>
  );
}
