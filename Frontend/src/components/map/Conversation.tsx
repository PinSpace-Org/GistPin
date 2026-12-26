'use client';
import { useEffect, useState } from 'react';
import { Bookmark, History, LoaderCircle, MessageCircle, Send, ArrowLeft } from 'lucide-react';
import { Loading, Skeleton } from './Working';
import { api, Pin, isQuestion, duration } from './data';

const stamp = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
function ids(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
}
export function remember(id: string, key = 'my-pins') {
  const list = ids(key);
  const next =
    key === 'saved-pins' && list.includes(id)
      ? list.filter((x) => x !== id)
      : [id, ...list.filter((x) => x !== id)];
  try {
    localStorage.setItem(key, JSON.stringify(next.slice(0, 250)));
  } catch {
    return false;
  }
  return next.includes(id);
}
type Reply = { id: number; body: string; created: number };
type Thread = { items: Reply[]; closes: number };
export function Conversation({
  pin,
  now,
  onChange,
}: {
  pin: Pin;
  now: number;
  onChange: () => void;
}) {
  const [thread, setThread] = useState<Thread>();
  const [body, setBody] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => ids('saved-pins').includes(pin.id));
  const [report, setReport] = useState('');
  const [reported, setReported] = useState(false);
  const [reporting, setReporting] = useState(false);
  async function sendReport() {
    setReporting(true);
    try {
      await api('report/' + pin.id, { reason: report });
      setReported(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Report unavailable.');
    } finally {
      setReporting(false);
    }
  }
  const question = isQuestion(pin);
  useEffect(() => {
    let active = true;
    const load = () =>
      api<Thread>('thread/' + pin.id)
        .then((t) => {
          if (active) setThread(t);
        })
        .catch(() => {
          if (active) setError('Conversation unavailable. Try again shortly.');
        });
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pin.id]);
  async function send() {
    if (!body.trim() || pending) return;
    setPending(true);
    setError('');
    try {
      const result = await api<Reply>('thread/' + pin.id, { text: body });
      setThread(
        (t) => t && { ...t, items: [result, ...t.items.filter((r) => r.id !== result.id)] },
      );
      setBody('');
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post.');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="thread" id="conversation">
      <div className="row">
        <h3>
          <MessageCircle size={18} />
          {question ? 'Answers' : 'Discussion'} {thread && '· ' + thread.items.length}
        </h3>
        <button
          className="link"
          aria-pressed={saved}
          onClick={() => setSaved(remember(pin.id, 'saved-pins'))}
        >
          <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
          {saved ? 'Saved' : 'Save pin'}
        </button>
      </div>
      {thread && thread.closes > now ? (
        <>
          <textarea
            aria-label={question ? 'Your answer' : 'Your reply'}
            maxLength={280}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              question
                ? 'Know a place? Share its name and what to expect.'
                : 'What has changed? Add a local update.'
            }
          />
          <div className="threadBar">
            <small>Public guest reply · off-chain</small>
            <button className="primary" disabled={pending || !body.trim()} onClick={send}>
              {pending ? <LoaderCircle className="spin" size={14} /> : <Send size={14} />}
              {pending ? 'Sending…' : question ? 'Answer' : 'Reply'}
            </button>
          </div>
          {question && <small>Answers close {stamp(thread.closes)}</small>}
        </>
      ) : thread ? (
        <small>Conversation closed · {stamp(thread.closes)}</small>
      ) : error ? null : (
        <Loading>Loading {question ? 'answers' : 'replies'}…</Loading>
      )}
      {error && <p role="alert">{error}</p>}
      {!pin.sample && (
        <details>
          <summary>Report this pin</summary>
          <p>Tell the review team why this pin needs a closer look.</p>
          <select
            aria-label="Report reason"
            value={report}
            onChange={(e) => setReport(e.target.value)}
          >
            <option value="">Choose a reason</option>
            {[
              'Spam',
              'Harassment',
              'False information',
              'Private information',
              'Dangerous content',
            ].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <button
            className="outline"
            disabled={!report || reported || reporting}
            onClick={sendReport}
          >
            {reporting && <LoaderCircle className="spin" size={14} />}
            {reporting ? 'Sending…' : reported ? 'Report received' : 'Send report'}
          </button>
        </details>
      )}
      {thread?.items.map((item) => (
        <article key={item.id}>
          <small>Guest · {stamp(item.created)}</small>
          <p>{item.body}</p>
        </article>
      ))}
    </div>
  );
}
export function Inbox({
  close,
  wallet,
  open,
}: {
  close: () => void;
  wallet: string;
  open: (p: Pin) => void;
}) {
  const [items, setItems] =
    useState<
      { key: string; pin: string; label: string; time: number; body: string; tx?: string }[]
    >();
  const [pins, setPins] = useState<Pin[]>([]);
  const [error, setError] = useState('');
  const [seen, setSeen] = useState<string[]>(() => ids('gistpin:activity-seen'));
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [events, history] = await Promise.all([
          api<NonNullable<typeof items>>('activity', { ids: ids('my-pins'), wallet }),
          api<Pin[]>('timeline', { ids: ids('my-pins'), wallet }),
        ]);
        if (active) {
          setItems(events);
          setPins(history);
          setError('');
        }
      } catch {
        if (active) setError('Inbox unavailable. Try again.');
      }
    }
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [wallet]);
  function view(pinId: string, key: string) {
    const next = [key, ...seen.filter((v) => v !== key)].slice(0, 200);
    setSeen(next);
    localStorage.setItem('gistpin:activity-seen', JSON.stringify(next));
    const pin = pins.find((p) => p.id === pinId);
    if (pin) open(pin);
  }
  return (
    <div className="panel timeline">
      <button className="back" onClick={close}>
        <ArrowLeft size={16} />
        Nearby updates
      </button>
      <h1>Activity</h1>
      <p className="muted">
        Replies, community checks and tips on your pins in this browser or connected wallet.
        Refreshes every 15 seconds.
      </p>
      {error && <p role="alert">{error}</p>}
      {!items && !error && <Skeleton label="Loading activity" />}
      {items && !items.length && !error && <p className="muted">No activity yet.</p>}
      {items?.map((e) => (
        <button className="entry" key={e.key} onClick={() => view(e.pin, e.key)}>
          <small>
            {stamp(e.time)} {seen.includes(e.key) ? '' : '· New'}
          </small>
          <strong>
            {e.label} · Pin #{e.pin}
          </strong>
          <span>{e.body}</span>
        </button>
      ))}
    </div>
  );
}
export function Timeline({
  wallet,
  now,
  open,
  close,
}: {
  wallet: string;
  now: number;
  open: (pin: Pin) => void;
  close: () => void;
}) {
  const [rows, setRows] = useState<Pin[]>();
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [filter, setFilter] = useState('All');
  useEffect(() => {
    let active = true;
    setRows(undefined);
    setError(false);
    api<Pin[]>('timeline', {
      ids: ids(saved ? 'saved-pins' : 'my-pins'),
      wallet: saved ? '' : wallet,
    })
      .then((r) => {
        if (active) setRows(r.sort((a, b) => b.created - a.created));
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [wallet, saved]);
  const list = rows?.filter((p) => filter === 'All' || (filter === 'Active') === p.expires > now);
  return (
    <div className="panel timeline">
      <button className="back" onClick={close}>
        <ArrowLeft size={16} />
        Nearby updates
      </button>
      <h1>My timeline</h1>
      <p className="muted">
        Posts from this browser
        {wallet ? ' and connected wallet' : '. Connect a wallet for its signed posts'}. Expired pins
        stay here.
      </p>
      <div className="modes">
        <button aria-pressed={!saved} onClick={() => setSaved(false)}>
          <History size={15} />
          My pins
        </button>
        <button aria-pressed={saved} onClick={() => setSaved(true)}>
          <Bookmark size={15} />
          Saved
        </button>
      </div>
      <div className="chips">
        {['All', 'Active', 'Expired'].map((k) => (
          <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
            {k}
          </button>
        ))}
      </div>
      {error ? (
        <p>Timeline unavailable. Reopen to retry.</p>
      ) : !list ? (
        <Skeleton label="Loading your timeline" />
      ) : !list.length ? (
        <p className="muted">
          {saved
            ? 'Save a pin from its conversation to revisit it here.'
            : 'No matching pins yet. New posts appear here automatically.'}
        </p>
      ) : (
        list.map((p) => (
          <button className="entry" key={p.id} onClick={() => open(p)}>
            <small>{stamp(p.created)}</small>
            <strong>
              {isQuestion(p) ? 'Question' : 'Update'} · {p.category}
            </strong>
            <span>{p.text}</span>
            <small>
              {duration(p.expires - now)} · {p.replyCount || 0}{' '}
              {isQuestion(p) ? 'answers' : 'replies'}
            </small>
          </button>
        ))
      )}
    </div>
  );
}
