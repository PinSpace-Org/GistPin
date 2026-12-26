import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import styles from './home.module.css';
export const metadata = {
  title: 'GistPin · Know what’s happening nearby',
  description: 'See what changed on your street. Check the original on Stellar Testnet.',
};
export default function Home() {
  return (
    <div className={styles.page}>
      <header>
        <Image src="/gistpin.svg" alt="GistPin" width={145} height={38} priority />
        <nav>
          <a href="#street">Walk the street</a>
          <Link href="/map">
            Open the map <ArrowUpRight size={17} />
          </Link>
        </nav>
      </header>
      <main>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>A clearer view of your neighbourhood</p>
            <h1>
              Know the street
              <br />
              <em>before you go.</em>
            </h1>
            <p>
              One block can change your plans. See what’s happening nearby, ask a neighbour, and
              check when an update was first posted.
            </p>
            <Link className={styles.cta} href="/map">
              Explore nearby <ArrowRight size={20} />
            </Link>
            <Link className={styles.second} href="/check">
              Check a forwarded message
            </Link>
            <small>Browse freely. Share a pin as a guest or with a Stellar wallet.</small>
          </div>
          <div className={styles.scene}>
            <Image
              src="/street.svg"
              alt="A person walking past a bus stop, café and community notice"
              width={1000}
              height={620}
              priority
            />
            <span className={styles.calloutOne}>Bus stop moved · 12 min ago</span>
            <span className={styles.calloutTwo}>Café open · 5 min ago</span>
            <span className={styles.calloutThree}>Crossing update · 2 min ago</span>
          </div>
        </section>
        <section id="street" className={styles.walk}>
          <p className={styles.eyebrow}>Walk with GistPin</p>
          <div className={styles.beat}>
            <b>01 / On your way</b>
            <h2>
              See the detour <em>before it slows you down.</em>
            </h2>
            <p>
              A local pin appears near your route. Choose a category, search the area, and see when
              it expires.
            </p>
          </div>
          <div className={styles.beat}>
            <b>02 / Around the corner</b>
            <h2>
              Ask what you <em>actually need.</em>
            </h2>
            <p>
              Need a quiet café or a bus that is still running? Ask nearby and keep the answer
              attached to that place.
            </p>
          </div>
          <div className={styles.beat}>
            <b>03 / Before you share</b>
            <h2>
              Check the original. <em>Then decide.</em>
            </h2>
            <p>
              Compare the wording of a forwarded alert with its Stellar Testnet receipt. See
              corrections and resolutions as they happen. <Link href="/check">Try it</Link>
            </p>
          </div>
        </section>
        <section className={styles.finish}>
          <p className={styles.eyebrow}>A public trail, with context</p>
          <h2>Fresh updates belong on a map. Their history belongs with them.</h2>
          <p>
            Choose an approximate or precise location. Posts can expire from the live map while
            their Testnet receipts stay available to check. A matching receipt confirms the wording
            and time, and leaves the judgement to you.
          </p>
          <div>
            <Link className={styles.cta} href="/map">
              Open the map <ArrowRight size={18} />
            </Link>
            <Link href="/map?pin=43">
              See a real Testnet pin <ArrowUpRight size={17} />
            </Link>
          </div>
        </section>
      </main>
      <footer>
        <Image src="/gistpin.svg" alt="GistPin" width={110} height={30} />
        <span>Local context, on Stellar Testnet.</span>
        <Link href="/study">Help shape GistPin</Link>
      </footer>
    </div>
  );
}
