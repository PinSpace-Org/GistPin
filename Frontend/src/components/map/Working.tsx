import { useEffect, useState } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import type { Work } from './wallet';

const SLOW = 9000;
// Shown over every view, so progress stays visible wherever the panel is scrolled.
export function Working({ work }: { work: Work }) {
  const step = work.steps[work.at];
  const [slow, setSlow] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSlow(step), SLOW);
    return () => clearTimeout(timer);
  }, [step]);
  const wallet = step === 'Approve in your wallet' || step === 'Connect your wallet';
  return (
    <section className="working" aria-label={work.title}>
      <strong>{work.title}</strong>
      <ol>
        {work.steps.map((name, i) => (
          <li
            key={name}
            className={i < work.at ? 'done' : i === work.at ? 'now' : ''}
            aria-current={i === work.at ? 'step' : undefined}
          >
            {i < work.at ? (
              <Check size={16} aria-label="Done" />
            ) : i === work.at ? (
              <LoaderCircle className="spin" size={16} aria-hidden />
            ) : (
              <i aria-hidden />
            )}
            {name}
          </li>
        ))}
      </ol>
      {(wallet || slow === step) && (
        <p>
          {wallet
            ? 'Your wallet opens in its own window. If you can’t see it, open the extension.'
            : 'Still working. Testnet can take up to 30 seconds. Keep this page open.'}
        </p>
      )}
      <span className="srOnly" role="status">
        {work.title}. {step}.
      </span>
    </section>
  );
}
export function Loading({ children }: { children: React.ReactNode }) {
  return (
    <p className="loading" role="status">
      <LoaderCircle className="spin" size={16} aria-hidden />
      {children}
    </p>
  );
}
export function Skeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div className="skeletons">
      <span className="srOnly" role="status">
        {label}
      </span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton" key={i} aria-hidden>
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
