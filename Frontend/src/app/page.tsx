import Image from 'next/image';
import { ArrowUpRight, ArrowRight, MapPinned, MessagesSquare, ShieldCheck } from 'lucide-react';
import Neighborhood from '@/components/landing/Neighborhood';
import styles from './home.module.css';

export const metadata = {
  title: 'GistPin · What’s happening nearby?',
  description:
    'Find local updates, ask neighbors a question and check when a report was posted on Stellar Testnet.',
};

const steps = [
  [
    MapPinned,
    'See what’s nearby',
    'Browse the map or pick a city. Filter by distance, then check how long each update has left.',
  ],
  [
    MessagesSquare,
    'Ask or share',
    'Ask a question or post what you saw. Choose an approximate area or a precise spot. Neighbors can reply right on the pin.',
  ],
  [
    ShieldCheck,
    'Check the original',
    'Compare a forwarded message with its Stellar Testnet receipt. A match confirms the wording and timestamp. You still need to judge the report.',
  ],
] as const;

export default function Home() {
  return (
    <div className={styles.home}>
      <nav aria-label="Main navigation">
        <Image src="/gistpin.svg" alt="GistPin" width={145} height={38} priority />
        <a href="#how">How it works</a>
        <a className={styles.navButton} href="/map">
          Open map <ArrowUpRight size={17} />
        </a>
      </nav>
      <div role="main">
        <div className={styles.hero}>
          <div>
            <h1>
              What’s happening <em>near you?</em>
            </h1>
            <p>
              Catch a bus detour, find a late-night food spot or ask the neighbors. GistPin puts
              local updates on a map while they’re still useful.
            </p>
            <a className={styles.cta} href="/map">
              Explore the map <ArrowRight size={20} />
            </a>
            <span className={styles.note}>No wallet needed to browse or post as a guest.</span>
          </div>
          <Neighborhood />
        </div>
        <div id="how" className={styles.how}>
          <h2>How GistPin works</h2>
          <div className={styles.steps}>
            {steps.map(([Icon, title, body]) => (
              <div key={title}>
                <Icon size={26} />
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
        <div className={styles.details}>
          <details>
            <summary>What happens when a pin expires?</summary>
            <p>
              Choose 15 minutes to 7 days on the map. After that, find your posts in My timeline on
              the same browser or reconnect the wallet you signed with.
            </p>
          </details>
          <details>
            <summary>Who can see my location?</summary>
            <p>
              Browsing doesn’t post your location. When you publish, the area or precise spot you
              choose stays public on Stellar Testnet even after the pin expires. Use approximate
              placement to keep the exact spot private.
            </p>
          </details>
          <details>
            <summary>Can I see a real receipt?</summary>
            <p>
              Open an expired sample pin and use Check a forwarded copy to see how changing a word
              affects verification.
            </p>
            <a href="/map?pin=7">
              Inspect a Testnet receipt <ArrowUpRight size={16} />
            </a>
          </details>
        </div>
      </div>
      <footer>
        GistPin · Stellar Testnet{' '}
        <a href="/map">
          Open map <ArrowRight size={16} />
        </a>
      </footer>
    </div>
  );
}
