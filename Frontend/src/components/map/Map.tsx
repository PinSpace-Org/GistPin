'use client';
import Image from 'next/image';
import Link from 'next/link';
import { Lifecycle } from './Lifecycle';
import { Conversation, Timeline, Inbox, remember } from './Conversation';
import { isQuestion } from './data';
import { History, MessageCircle, RadioTower } from 'lucide-react';
import { type ComponentProps, useMemo, useState, useEffect, useRef, useCallback } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  CircleMarker,
  Rectangle,
  Tooltip,
  useMapEvents,
  Circle,
} from 'react-leaflet';
import { divIcon, latLng, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ArrowUpRight,
  Compass,
  RefreshCw,
  SlidersHorizontal,
  Locate,
  Contrast,
  ArrowLeft,
  Search,
  Wallet,
  Plus,
  LocateFixed,
  MapPin,
  Clock3,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  ShieldCheck,
  Share2,
  X,
  LoaderCircle,
  Map as MapIcon,
  List,
  ThumbsUp,
  ThumbsDown,
  Minus,
  Radio,
} from 'lucide-react';
import {
  topics,
  Topic,
  Pin,
  Check as Receipt,
  places,
  samples,
  nearbySamples,
  api,
  fingerprint,
  short,
  explorer,
  duration,
} from './data';

type Point = [number, number];
const sets = Object.keys(topics) as Topic[];
const time = () => Math.floor(Date.now() / 1000);
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.');
type Placement = 'approximate' | 'device' | 'picked';
// Geohash alternates longitude and latitude bits. Send only the public cell center.
function publicCell([lat, lon]: Point, precision: number) {
  const bits = precision * 5;
  const height = 180 / 2 ** Math.floor(bits / 2),
    width = 360 / 2 ** Math.ceil(bits / 2);
  const snap = (x: number, step: number, min: number) =>
    min + (Math.max(1, Math.ceil((x - min) / step)) - 0.5) * step;
  const y = snap(lat, height, -90),
    x = snap(lon, width, -180);
  return {
    point: [y, x] as Point,
    bounds: [
      [y - height / 2, x - width / 2],
      [y + height / 2, x + width / 2],
    ] as [Point, Point],
  };
}
function PickSpot({ choose }: { choose: (point: Point) => void }) {
  useMapEvents({
    click(e) {
      const p = e.latlng.wrap();
      choose([p.lat, p.lng]);
    },
  });
  return null;
}
function View({ onMove }: { onMove: (p: Point) => void }) {
  const map = useMapEvents({
    moveend() {
      const c = map.getCenter().wrap();
      onMove([c.lat, c.lng]);
    },
  });
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}
function CategoryIcon({ name }: { name: Topic | 'All' }) {
  const Icon = name === 'All' ? Layers : topics[name].Icon;
  return <Icon size={15} aria-hidden />;
}
function Badge({ category }: { category: Topic }) {
  const { Icon, color, bg } = topics[category];
  return (
    <span className="badge" style={{ background: bg, color }}>
      <Icon size={19} />
    </span>
  );
}
function PinMarker({
  pin,
  active = false,
  dropping = false,
  ...props
}: ComponentProps<typeof Marker> & {
  pin: Pick<Pin, 'category' | 'id'>;
  active?: boolean;
  dropping?: boolean;
}) {
  const { id, category } = pin;
  // Leaflet replaces the marker DOM when the icon instance changes.
  const icon = useMemo(
    () => marker({ id, category }, dropping, active),
    [id, category, dropping, active],
  );
  return <Marker {...props} icon={icon} />;
}
function marker(p: Pick<Pin, 'category' | 'id'>, dropping: boolean, active: boolean) {
  return divIcon({
    className: dropping ? 'dotWrap dropping' : 'dotWrap',
    iconSize: [48, 48],
    // The logo needle ends at (0, 6), or (24, 45) in the rendered icon.
    iconAnchor: [24, 45],
    html: renderToStaticMarkup(
      <span
        className={active ? 'mapPushpin selected' : 'mapPushpin'}
        style={{ backgroundImage: 'url("' + pushpin(topics[p.category].color, p.id) + '")' }}
        aria-hidden="true"
      />,
    ),
  });
}
import { pushpin } from './pushpin';
import { feed, revision } from './activity';
import { findPosition, locationHelp, wasDenied } from './position';
import { Skeleton, Working } from './Working';
import {
  connectWallet,
  fund,
  publish,
  sign,
  startWork,
  toStep,
  type Step,
  type Work,
} from './wallet';
const seenKey = 'gistpin:seen:v1';
function readSeen(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(seenKey) || '{}') ?? {};
  } catch {
    return {};
  }
}

export default function Map() {
  const map = useRef<LeafletMap | null>(null);
  const [hover, setHover] = useState('');
  const [muted, setMuted] = useState(true);
  const [center, setCenter] = useState<Point>([20, 0]);
  const [place, setPlace] = useState('Choose area');
  const [justPosted, setJustPosted] = useState('');
  useEffect(() => {
    if (!justPosted) return;
    const timer = setTimeout(() => setJustPosted(''), 650);
    return () => clearTimeout(timer);
  }, [justPosted]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [now, setNow] = useState(time);
  const [fix, setFix] = useState<{ point: Point; accuracy: number } | null>(null);
  const [reference, setReference] = useState<Pin | null>(null);
  const [examples, setExamples] = useState(false);
  const initialized = useRef(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Topic | 'All'>('All');
  const [wallet, setWallet] = useState('');
  const [selected, select] = useState<Pin | null>(null);
  const [tipTx, setTipTx] = useState('');
  const [tipState, setTipState] = useState('');
  const checkVersion = useRef(0);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirmedId, setConfirmedId] = useState('');
  const [postError, setPostError] = useState('');
  const [notice, setNotice] = useState('');
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [work, setWork] = useState<Work | null>(null);
  const busy = !!work;
  const [connecting, setConnecting] = useState(false);
  const [unfunded, setUnfunded] = useState('');
  const [tilesLoading, setTilesLoading] = useState(false);
  const [timeline, setTimeline] = useState(false);
  const [inbox, setInbox] = useState(false);
  const [activityCount, setActivityCount] = useState(0);
  const [kind, setKind] = useState<'update' | 'question'>('update');
  const [popup, setPopup] = useState(false);
  const [compose, setCompose] = useState(false);
  const [category, setCategory] = useState<Topic>('Transit');
  const [text, setText] = useState('');
  const [ttl, setTtl] = useState(3600);
  const [copy, setCopy] = useState('');
  const [compare, setCompare] = useState('');
  const [mobileMap, setMobileMap] = useState(false);
  const [radius, setRadius] = useState(5);
  const [signed, setSigned] = useState(false);
  const [pending, setPending] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);
  const live = selected ? pins.find((p) => p.id === selected.id) || selected : null;
  const origin = latLng(center);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const seen = JSON.parse(localStorage.getItem('gistpin:activity-seen') || '[]');
        const events = await api<{ key: string }[]>('activity', {
          ids: JSON.parse(localStorage.getItem('my-pins') || '[]'),
          wallet,
        });
        if (active) setActivityCount(events.filter((e) => !seen.includes(e.key)).length);
      } catch {
        /* Keep map available if activity is offline. */
      }
    }
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [wallet, inbox]);
  const [seen, setSeen] = useState<Record<string, string>>(readSeen);
  const activeId = live && !mobileMap && !compose ? live.id : null;
  const version = live ? revision(live) : '';
  useEffect(() => {
    function sync() {
      setSeen(readSeen());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    if (!activeId) return;
    const id = activeId;
    function mark() {
      if (document.hidden) return;
      const next = { ...readSeen(), [id]: version };
      try {
        localStorage.setItem(seenKey, JSON.stringify(next));
      } catch {
        /* Keep session state when storage is blocked. */
      }
      setSeen((prev) => ({ ...prev, ...next }));
    }
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [activeId, version]);
  const { visible, counts, unread } = feed(
    examples
      ? reference
        ? nearbySamples([reference.lat, reference.lon])
        : fix
          ? nearbySamples(fix.point)
          : samples
      : pins,
    now,
    query,
    radius,
    (p) => origin.distanceTo([p.lat, p.lon]),
    filter,
    seen,
  );
  const [placement, setPlacement] = useState<Placement>('approximate');
  const [picked, setPicked] = useState<Point | null>(null);
  const [consent, setConsent] = useState('');
  const precise = placement !== 'approximate';
  const target =
    placement === 'device'
      ? fix?.point
      : placement === 'picked'
        ? picked
        : place === 'Choose area'
          ? null
          : center;
  const preview = target ? publicCell(target, precise ? 11 : 6) : null;
  const key = placement + ':' + preview?.point.join(',');
  const allowed = !!preview && (!precise || consent === key);
  const distance = preview && fix ? Math.round(latLng(fix.point).distanceTo(preview.point)) : null;
  const chooseSpot = (point: Point) => {
    setConsent('');
    setPicked(point);
  };
  const [geoError, setGeoError] = useState('');
  const request = useRef(0);
  // Moving the map from code must not count as the visitor leaving the chosen place.
  const jumping = useRef(false);
  const jump = useCallback((point: Point, name: string, zoom = 13) => {
    request.current++;
    setLocationBusy(false);
    setGeoError('');
    history.replaceState(null, '', location.pathname);
    setReference(null);
    setNetworkArea(null);
    setPlace(name);
    setExamples(false);
    setCenter(point);
    select(null);
    setQuery('');
    setFilter('All');
    jumping.current = true;
    map.current?.setView(point, zoom, { animate: false });
    jumping.current = false;
  }, []);
  const [fallback, setFallback] = useState(false);
  // The rough area from the visitor's network. Only for browsing, never for placing a pin.
  const [networkArea, setNetworkArea] = useState<Point | null>(null);
  const locate = useCallback(
    async (purpose: 'arrive' | 'browse' | 'pin' = 'browse') => {
      const token = ++request.current;
      const stale = () => token !== request.current;
      setLocationBusy(true);
      setConsent('');
      setFix(null);
      setNetworkArea(null);
      setGeoError('');
      try {
        const { coords } = await findPosition(navigator.geolocation, purpose === 'pin');
        if (stale()) return;
        const point: Point = [coords.latitude, coords.longitude];
        setFix({ point, accuracy: Math.ceil(coords.accuracy) });
        const showSamples = new URLSearchParams(location.search).get('preview') === 'nearby';
        jump(
          point,
          'Near me',
          Math.max(3, Math.min(17, Math.round(Math.log2(12000000 / Math.max(coords.accuracy, 1))))),
        );
        if (showSamples) {
          setExamples(true);
          map.current?.setView(point, 16, { animate: false });
        }
        setMobileMap(true);
      } catch (err) {
        if (stale()) return;
        if (purpose === 'browse' && !wasDenied(err)) {
          const area = await api<{ lat?: number; lon?: number }>('area').catch(() => null);
          if (stale()) return;
          if (area?.lat !== undefined && area.lon !== undefined) {
            jump([area.lat, area.lon], 'Near me', 11);
            setNetworkArea([area.lat, area.lon]);
            return;
          }
        }
        setLocationBusy(false);
        setFallback(purpose === 'arrive');
        setGeoError(locationHelp(err, navigator.userAgent));
      }
    },
    [jump],
  );
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('pin')) locate('arrive');
    const cancel = () => {
      request.current++;
    };
    return () => {
      cancel();
    };
  }, [locate]);
  // Without a location, start where there is something to read instead of an empty world map.
  useEffect(() => {
    if (!fallback || !loaded) return;
    setFallback(false);
    const [latest] = pins;
    if (latest) jump([latest.lat, latest.lon], 'Map area');
    else {
      jump(places.Lagos, 'Lagos');
      setExamples(true);
    }
  }, [fallback, loaded, pins, jump]);
  function open(p: Pin) {
    setPopup(false);
    setHover('');
    checkVersion.current++;
    setTipTx('');
    setTipState('');
    setCompose(false);
    if (!p.sample) history.replaceState(null, '', location.pathname + '?pin=' + p.id);
    select(p);
    setMobileMap(false);
    setReceipt(null);
    setCompare('');
    setCopy('');
    map.current?.setView([p.lat, p.lon], Math.max(13, map.current.getZoom()));
  }
  const reload = useCallback(async () => {
    try {
      const rows = await api<Pin[]>(
        'posts?pin=' + encodeURIComponent(new URLSearchParams(location.search).get('pin') || ''),
      );
      setPins(rows);
      setLoaded(true);
      setOffline(false);
      if (!initialized.current) {
        initialized.current = true;
        const id = new URLSearchParams(location.search).get('pin');
        const pin = rows.find((p) => p.id === id);
        if (pin && new URLSearchParams(location.search).get('preview') === 'pin') {
          const point: Point = [pin.lat, pin.lon];
          setReference(pin);
          setCenter(point);
          setPlace('Map area');
          setExamples(true);
          setMobileMap(true);
          map.current?.setView(point, 16, { animate: false });
        } else if (pin) {
          setCenter([pin.lat, pin.lon]);
          setPlace(
            latLng(places.Lagos).distanceTo([pin.lat, pin.lon]) < 30000 ? 'Lagos' : 'Shared pin',
          );
          open(pin);
        } else if (id) setNotice('Pin unavailable on this index.');

        const pendingTx = localStorage.getItem('pending-tx');
        const pendingRequest = localStorage.getItem('gistpin:request-id');
        if (pendingTx) setPending(pendingTx);
        else if (pendingRequest)
          api<{ tx?: string }>('recover/' + pendingRequest)
            .then((r) => {
              if (r.tx) {
                setPending(r.tx);
                localStorage.setItem('pending-tx', r.tx);
              }
            })
            .catch(() => {});
      }
      return rows;
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    reload();
    const poll = setInterval(reload, 15000),
      clock = setInterval(() => setNow(time()), 5000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [reload]);
  useEffect(() => {
    if (!notice && !confirmedId) return;
    const timer = setTimeout(() => {
      setNotice('');
      setConfirmedId('');
    }, 9000);
    return () => clearTimeout(timer);
  }, [notice, confirmedId]);
  const inspect = useCallback(
    async (p: Pin) => {
      const version = ++checkVersion.current;
      setChecking(true);
      setReceipt(null);
      setCompare('');
      try {
        const check = await api<Receipt>('check/' + p.id);
        check.matches = check.matches && check.hash === (await fingerprint(p));
        if (version !== checkVersion.current) return;
        setReceipt(check);
        if (check.hidden) await reload();
      } catch {
        setNotice('Could not verify this pin. Retry when Testnet is available.');
      } finally {
        if (version === checkVersion.current) setChecking(false);
      }
    },
    [reload],
  );
  useEffect(() => {
    if (selected && !selected.sample) inspect(selected);
  }, [selected, inspect]);
  async function connect() {
    setConnecting(true);
    try {
      const address = await connectWallet();
      setWallet(address);
      return address;
    } finally {
      setConnecting(false);
    }
  }
  const step = (name: Step) => setWork((w) => toStep(w, name));
  // An account that was never funded does not exist on Testnet, so offer to fund it here.
  function explain(e: unknown, address?: string) {
    if ((e as { code?: string }).code === 'unfunded' && address) setUnfunded(address);
    else setNotice(errorText(e));
  }
  async function addFunds() {
    if (work) return;
    setWork({ title: 'Funding your wallet', steps: ['Add free test XLM'], at: 0 });
    try {
      await fund(unfunded);
      setUnfunded('');
      setPostError('');
      setNotice('Your wallet has test XLM now. Try again.');
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setWork(null);
    }
  }
  async function finish(hash: string) {
    setWork(
      (w) =>
        toStep(w, 'Wait for confirmation') ?? {
          title: 'Checking your transaction',
          steps: ['Wait for confirmation'],
          at: 0,
        },
    );
    for (let i = 0; i < 18; i++) {
      const result = await api<Pin & { pending?: boolean; failed?: boolean; unknown?: boolean }>(
        'status/' + hash,
      );
      if (result.failed || result.unknown) {
        if (result.failed) {
          setPending('');
          localStorage.removeItem('pending-tx');
          localStorage.removeItem('gistpin:request-id');
        }
        setNotice(
          result.failed
            ? 'Stellar did not record this pin. Nothing was published. Please try again.'
            : 'Receipt unavailable. Check Stellar Explorer before retrying.',
        );
        return;
      }
      if (!result.pending) {
        setPending('');
        localStorage.removeItem('pending-tx');
        localStorage.removeItem('gistpin:request-id');
        setExamples(false);
        await reload();
        setText('');
        setCompose(false);
        setFilter('All');
        setQuery('');
        if (!result.category || !sets.includes(result.category))
          setNotice('Response recorded on Stellar.');
        else {
          remember(result.id);
          const key = localStorage.getItem('gistpin:pending-owner');
          if (key) {
            localStorage.setItem('gistpin:owner:' + result.id, key);
            localStorage.removeItem('gistpin:pending-owner');
          }
          setTimeline(false);
          open({ ...result, votes: [] });
          setJustPosted(result.id);
          setMobileMap(true);
          setNotice('');
          setConfirmedId(result.id);
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1800));
    }
    setNotice('Still waiting for Testnet. Use the pending receipt to recheck.');
  }
  async function tip(p: Pin) {
    if (busy || tipTx || !receipt?.matches) return;
    let from = wallet;
    try {
      setWork(startWork('Sending your tip', true, !!wallet));
      from ||= await connect();
      step('Prepare the transaction');
      const draft = await api<{ xdr: string; to: string; token: string }>('tips', {
        from,
        id: p.id,
      });
      if (draft.to !== p.author) throw Error('Recipient mismatch.');
      step('Approve in your wallet');
      const signed = await sign(draft.xdr, from);
      step('Send to Stellar');
      const { tx } = await api<{ tx: string }>('tips', { signed, token: draft.token });
      setTipTx(tx);
      setTipState('Pending');
      step('Wait for confirmation');
      for (let i = 0; i < 15; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        const { status } = await api<{ status: string }>('tips/' + tx);
        if (status !== 'NOT_FOUND') {
          setTipState(status === 'SUCCESS' ? 'Confirmed' : 'Failed');
          setNotice(
            status === 'SUCCESS' ? 'Tip confirmed on Stellar.' : 'The tip did not go through.',
          );
          return;
        }
      }
      setNotice('Still waiting for Testnet. Use View tip to check it.');
    } catch (e) {
      explain(e, from);
    } finally {
      setWork(null);
    }
  }
  async function post(response?: 'Confirm' | 'Dispute') {
    if (busy || pending || (!response && !allowed)) return;
    const withWallet = !!response || signed;
    let author = withWallet ? wallet : undefined;
    try {
      setPostError('');
      setConfirmedId('');
      setUnfunded('');
      setNotice('');
      setWork(
        startWork(
          response
            ? 'Publishing your response'
            : withWallet
              ? 'Publishing your signed pin'
              : 'Publishing your pin as a guest',
          withWallet,
          !!wallet,
        ),
      );
      if (withWallet) author ||= await connect();
      const requestId = crypto.randomUUID();
      localStorage.setItem('gistpin:request-id', requestId);
      if (!withWallet) localStorage.setItem('gistpin:pending-owner', crypto.randomUUID());
      const tx = await publish(
        response
          ? { category: response, parent: live?.id, requestId }
          : {
              text,
              requestId,
              ownerKey: localStorage.getItem('gistpin:pending-owner'),
              category,
              ttl,
              lat: preview?.point[0],
              lon: preview?.point[1],
              placement,
              kind,
              sharePrecise: precise && consent === key,
            },
        author,
        step,
      );
      setPending(tx);
      localStorage.setItem('pending-tx', tx);
      await finish(tx);
    } catch (e) {
      if (!response) setPostError(errorText(e));
      explain(e, author);
    } finally {
      setWork(null);
    }
  }
  // Send the wording with its link, so whoever receives it can check for a newer version.
  async function share(p: Pin) {
    const message = p.text + '\n' + location.origin + '/map?pin=' + p.id;
    try {
      if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        setNotice('Copied the wording and pin link.');
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        setNotice('Sharing is unavailable. Copy the address from your browser.');
    }
  }
  function toggleExamples() {
    if (reference) return jump([reference.lat, reference.lon], 'Map area', 16);
    request.current++;
    setLocationBusy(false);
    setGeoError('');
    if (examples && fix) return jump(fix.point, 'Near me', 15);
    if (!examples) {
      jump(fix?.point ?? places.Lagos, fix ? 'Near me' : 'Lagos', fix ? 16 : 13);
    }
    setExamples(!examples);
    setFilter('All');
    setQuery('');
    select(null);
  }
  const switchView = () => setMobileMap(!mobileMap);
  const add = () => {
    setPostError('');
    setConfirmedId('');
    setTimeline(false);
    setPopup(false);
    setKind('update');
    setPlacement('approximate');
    setConsent('');
    setPicked(null);
    if (examples && fix) jump(fix.point, 'Near me', 14);
    else if (map.current && map.current.getZoom() > 14) map.current.setZoom(14, { animate: false });
    setCompose(true);
    select(null);
    setMobileMap(false);
    setExamples(false);
    setSigned(!!wallet);
  };
  const expires = live ? live.expires - now : 0;
  const blocked = busy || !!pending;
  const loadingFeed = !loaded && !examples;
  return (
    <div className={'shell ' + (mobileMap ? 'mapMode' : '') + (compose ? ' composing' : '')}>
      <header>
        <button
          disabled={busy}
          className="brand"
          onClick={() => {
            history.replaceState(null, '', location.pathname);
            setTimeline(false);
            setCompose(false);
            select(null);
            setQuery('');
            setFilter('All');
            setMobileMap(false);
          }}
        >
          <Image src="/gistpin.svg" alt="GistPin" width={141} height={37} priority />
        </button>
        <label className="city">
          <MapPin size={16} />
          {place}
          <ChevronDown size={15} />
          <select
            aria-label="Choose city"
            value={place}
            onChange={(e) => {
              if (e.target.value === 'Near me') locate();
              else jump(places[e.target.value], e.target.value);
            }}
          >
            {place === 'Choose area' && <option disabled>Choose area</option>}
            {place === 'Shared pin' && <option>Shared pin</option>}
            {place === 'Map area' && <option disabled>Map area</option>}
            {Object.keys(places).map((n) => (
              <option key={n}>{n}</option>
            ))}
            <option>Near me</option>
          </select>
        </label>
        <button
          className="timelineLink"
          aria-label="My timeline"
          title="My timeline"
          disabled={busy}
          onClick={() => {
            request.current++;
            setLocationBusy(false);
            setTimeline(true);
            setCompose(false);
            select(null);
            setMobileMap(false);
            history.replaceState(null, '', location.pathname);
          }}
        >
          <History size={18} />
          <span>My timeline</span>
        </button>
        <button
          className="outline"
          onClick={() => {
            setInbox(true);
            setTimeline(false);
            select(null);
            setCompose(false);
            setMobileMap(false);
          }}
        >
          Activity {activityCount > 0 && '· ' + activityCount}
        </button>
        <span className="network">
          <i />
          Stellar Testnet
        </span>
        <button
          className="outline wallet"
          title={wallet ? 'Disconnect wallet' : 'Connect wallet'}
          disabled={connecting || busy}
          onClick={() =>
            wallet
              ? (setWallet(''), setSigned(false))
              : connect().catch((e) => setNotice(errorText(e)))
          }
        >
          {connecting ? <LoaderCircle className="spin" size={17} /> : <Wallet size={17} />}
          {connecting ? 'Connecting…' : wallet ? short(wallet) : 'Connect wallet'}
        </button>
        <button className="primary new" onClick={add} disabled={blocked}>
          <Plus size={19} />
          Drop a pin
        </button>
      </header>
      <main>
        <aside>
          {offline && <p className="warn">Index offline · reconnecting</p>}
          {pending && !busy && (
            <div className="warn">
              <a href={explorer(pending)} target="_blank" rel="noreferrer">
                Pending transaction ↗
              </a>
              <button
                className="link"
                onClick={() =>
                  finish(pending)
                    .catch((e) => setNotice(errorText(e)))
                    .finally(() => setWork(null))
                }
              >
                Recheck
              </button>
            </div>
          )}
          {inbox ? (
            <Inbox
              wallet={wallet}
              close={() => {
                setInbox(false);
                setActivityCount(0);
              }}
              open={(p) => {
                setInbox(false);
                open(p);
              }}
            />
          ) : timeline && !live ? (
            <Timeline wallet={wallet} now={now} open={open} close={() => setTimeline(false)} />
          ) : compose ? (
            <div className="panel">
              <button className="back" onClick={() => setCompose(false)} disabled={busy}>
                <ArrowLeft size={17} />
                Back to feed
              </button>
              <h1>Drop a pin</h1>
              <div className="modes postKind">
                <button aria-pressed={kind === 'update'} onClick={() => setKind('update')}>
                  <RadioTower size={16} />
                  Local update
                </button>
                <button aria-pressed={kind === 'question'} onClick={() => setKind('question')}>
                  <MessageCircle size={16} />
                  Ask nearby
                </button>
              </div>
              <p className="muted">
                {kind === 'update'
                  ? 'Share something you saw. Include what changed and when.'
                  : 'Ask for local recommendations. Answers stay open for seven days.'}
              </p>
              <div className="chips">
                {sets.map((k) => (
                  <button
                    aria-pressed={category === k}
                    key={k}
                    className={category === k ? 'on' : ''}
                    onClick={() => setCategory(k)}
                  >
                    <CategoryIcon name={k} />
                    {k}
                  </button>
                ))}
              </div>
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={280}
                placeholder={
                  kind === 'question'
                    ? 'Where can I find a quiet café with Wi-Fi?'
                    : 'The market entrance moved to the east gate this morning.'
                }
              />
              <small>{text.length}/280 · Leave out names and private addresses.</small>
              <label className="field">
                On map for
                <select value={ttl} onChange={(e) => setTtl(+e.target.value)}>
                  {[900, 3600, 21600, 86400, 259200, 604800].map((n, i) => (
                    <option key={n} value={n}>
                      {['15 minutes', '1 hour', '6 hours', '24 hours', '3 days', '7 days'][i]}
                    </option>
                  ))}
                </select>
              </label>
              <section className="placement">
                <strong>
                  <MapPin size={17} />
                  Pin location
                </strong>
                <div className="modes" role="group" aria-label="Pin location">
                  {(['approximate', 'device', 'picked'] as const).map((mode, i) => (
                    <button
                      key={mode}
                      disabled={blocked}
                      aria-pressed={placement === mode}
                      onClick={() => {
                        setPlacement(mode);
                        setConsent('');
                        if (mode === 'device') locate('pin');
                        if (mode === 'picked') {
                          setPicked(null);
                          setMobileMap(true);
                        }
                        if (mode === 'approximate' && map.current && map.current.getZoom() > 14)
                          map.current.setZoom(14, { animate: false });
                      }}
                    >
                      {['Approximate', 'My location', 'Pick on map'][i]}
                    </button>
                  ))}
                </div>
                <p className={placement === 'device' && locationBusy ? 'loading' : ''}>
                  {placement === 'device' && locationBusy && (
                    <LoaderCircle className="spin" size={16} />
                  )}
                  {placement === 'approximate'
                    ? 'Only the shaded area’s center is shared. Pan to change areas.'
                    : placement === 'device'
                      ? locationBusy
                        ? 'Getting a fresh location…'
                        : fix
                          ? 'Device estimate · accuracy ±' +
                            fix.accuracy +
                            ' m. Panning will not change this pin.'
                          : geoError || 'A device fix is required.'
                      : 'Tap the map or drag the marker to choose a public spot.'}
                </p>
                {preview && (
                  <p className="publicPosition">
                    Public pin ·{' '}
                    {distance !== null
                      ? (distance < 1000 ? distance + ' m' : (distance / 1000).toFixed(1) + ' km') +
                        ' from your device estimate'
                      : 'Map preview ready'}
                  </p>
                )}
                {placement === 'device' && (
                  <button className="link" disabled={locationBusy} onClick={() => locate('pin')}>
                    Refresh location
                  </button>
                )}
                {placement !== 'device' && (
                  <button
                    className="link"
                    onClick={() => {
                      setMobileMap(true);
                      if (preview) map.current?.panTo(preview.point);
                    }}
                  >
                    {preview ? 'View public marker' : 'Choose on map'}
                  </button>
                )}
                {precise && preview && (
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={consent === key}
                      onChange={(e) => setConsent(e.target.checked ? key : '')}
                    />
                    I understand this precise spot will be public on Stellar Testnet even after
                    expiry.
                  </label>
                )}
              </section>
              <label className="field">
                Sign with wallet
                <input
                  type="checkbox"
                  checked={signed}
                  onChange={(e) => setSigned(e.target.checked)}
                />
              </label>
              <p className="muted">
                Your text is public on this index. Its digest, area and{' '}
                {signed ? 'wallet address' : 'guest transaction'} remain on Testnet after expiry.
              </p>
              <button
                className="primary full"
                disabled={blocked || !text.trim() || offline || locationBusy || !allowed}
                onClick={() => post()}
              >
                {busy ? <LoaderCircle className="spin" size={18} /> : <MapPin size={18} />}
                {busy ? 'Publishing…' : 'Publish on Testnet'}
              </button>
              {postError && (
                <p className="warn" role="alert">
                  {postError}
                </p>
              )}
            </div>
          ) : live ? (
            <div className="panel detail">
              <button
                className="back"
                disabled={busy}
                onClick={() => {
                  select(null);
                  history.replaceState(null, '', location.pathname);
                }}
              >
                <ArrowLeft size={17} />
                {timeline ? 'My timeline' : 'All updates'}
              </button>
              <div className="row identity">
                <Badge category={live.category} />
                <strong>
                  {isQuestion(live) ? 'Question · ' : ''}
                  {live.category}
                </strong>
                <small className={'life ' + (expires <= 0 ? 'past' : '')}>
                  <Clock3 size={14} />
                  {live.sample ? 'Sample' : duration(expires)}
                </small>
              </div>
              <h2>{receipt?.hidden ? 'Hidden by a moderator' : live.text}</h2>
              {live.sample ? (
                <>
                  <p className="muted">{live.sample} · Example only. No transaction was sent.</p>
                  <button className="primary full" onClick={add}>
                    Create a real pin
                  </button>
                </>
              ) : (
                <>
                  {expires <= 0 && (
                    <p className="expiredNote">
                      This pin has left the live map. Its original wording is still available.
                    </p>
                  )}
                  <div className="byline">
                    <span>{live.author ? 'Signed by ' + short(live.author) : 'Guest'}</span> ·{' '}
                    {new Date(live.created * 1000).toLocaleString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </div>
                  <Lifecycle
                    key={'lifecycle-' + live.id}
                    pin={live}
                    wallet={wallet}
                    blocked={blocked}
                    setWork={setWork}
                    onChange={async (message) => {
                      const updated = (await reload())?.find((p) => p.id === live.id);
                      if (updated) inspect(updated);
                      setNotice(message);
                    }}
                  />
                  {!receipt?.hidden && !live.bundled && (
                    <Conversation key={live.id} pin={live} now={now} onChange={reload} />
                  )}
                  <section
                    className={
                      'receipt ' +
                      (receipt?.matches && !receipt.hidden ? 'matched' : receipt ? 'mismatch' : '')
                    }
                  >
                    <strong>
                      {checking ? (
                        <LoaderCircle className="spin" size={19} />
                      ) : (
                        <ShieldCheck size={19} />
                      )}
                      {checking
                        ? 'Checking Stellar…'
                        : receipt?.hidden
                          ? 'Hidden'
                          : receipt?.matches
                            ? 'Content matches Stellar'
                            : receipt
                              ? 'Content mismatch'
                              : 'Unverified'}
                    </strong>
                    <p>
                      The receipt checks the text, area and expiry. It can’t confirm the event
                      itself.
                    </p>
                    <div className="receiptLinks">
                      <a href={explorer(live.tx)} target="_blank" rel="noreferrer">
                        Transaction #{live.id} <ArrowUpRight size={15} />
                      </a>
                      <button className="link" disabled={checking} onClick={() => inspect(live)}>
                        <RefreshCw size={14} className={checking ? 'spin' : ''} />
                        Check again
                      </button>
                    </div>
                    <details>
                      <summary>Check a forwarded copy</summary>
                      <textarea
                        value={copy}
                        placeholder="Paste the original wording"
                        onChange={(e) => {
                          setCopy(e.target.value);
                          setCompare('');
                        }}
                      />
                      <button
                        className="outline"
                        disabled={!copy || !receipt}
                        onClick={async () =>
                          setCompare(
                            (await fingerprint(live, copy)) === receipt?.hash
                              ? 'Exact match'
                              : 'Different wording',
                          )
                        }
                      >
                        Compare text
                      </button>{' '}
                      {compare}
                    </details>
                  </section>
                  {!isQuestion(live) && !live.bundled && (
                    <>
                      <h3>Community check</h3>
                      <p className="muted">
                        Sign a public response with your wallet. Only your latest response counts.
                      </p>
                      <div className="actions">
                        {(['Confirm', 'Dispute'] as const).map((k, i) => (
                          <button
                            className="outline"
                            key={k}
                            disabled={
                              blocked || expires <= 30 || !receipt?.matches || receipt.hidden
                            }
                            onClick={() => post(k)}
                          >
                            {i ? <ThumbsDown size={16} /> : <ThumbsUp size={16} />}
                            {k} · {live.votes.filter((v) => v.category === k).length}
                          </button>
                        ))}
                      </div>
                      {live.votes.map((v) => (
                        <a key={v.id} href={explorer(v.tx)} target="_blank" rel="noreferrer">
                          {v.category} · {short(v.author)} ↗
                        </a>
                      ))}
                    </>
                  )}
                  {live.author && live.author !== wallet && expires > 0 && (
                    <section>
                      <strong>Thank the contributor</strong>
                      <p>
                        0.1 test XLM to {short(live.author)} · no real value. Review the recipient
                        and fee in your wallet.
                      </p>
                      {tipTx ? (
                        <a href={explorer(tipTx)} target="_blank" rel="noreferrer">
                          {tipState} · View tip ↗
                        </a>
                      ) : (
                        <button
                          className="outline"
                          disabled={blocked || expires <= 30 || !receipt?.matches || receipt.hidden}
                          onClick={() => tip(live)}
                        >
                          Review Testnet tip
                        </button>
                      )}
                    </section>
                  )}
                  <button className="primary full" onClick={() => share(live)}>
                    <Share2 size={16} />
                    Share this pin
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="intro">
                <div className="row">
                  <h1>Around you</h1>
                  <label className="range">
                    <SlidersHorizontal size={14} />
                    {radius} km
                    <ChevronDown size={14} />
                    <select
                      aria-label="Search radius"
                      value={radius}
                      onChange={(e) => setRadius(+e.target.value)}
                    >
                      {[1, 3, 5, 10, 25].map((r) => (
                        <option value={r} key={r}>
                          {r} km
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className={'muted ' + (locationBusy ? 'loading' : '')}>
                  {locationBusy && <LoaderCircle className="spin" size={16} />}
                  {locationBusy
                    ? 'Finding your location…'
                    : geoError ||
                      (examples
                        ? fix
                          ? 'Sample pins around you · visible only here.'
                          : reference
                            ? 'Sample pins around pin #' + reference.id
                            : 'Explore sample updates from Lagos.'
                        : networkArea
                          ? 'Approximate area from your network. Move the map if it’s off.'
                          : 'Showing posts near the map center.')}
                </p>
                {geoError && (
                  <button className="link" onClick={() => locate()}>
                    <LocateFixed size={16} />
                    Retry location
                  </button>
                )}
                <label className="search">
                  <Search size={18} />
                  <input
                    placeholder="Search local updates"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button aria-label="Clear search" onClick={() => setQuery('')}>
                      <X size={15} />
                    </button>
                  )}
                </label>
                <div className="chips">
                  {(['All', ...sets] as const).map((k) => (
                    <button
                      aria-label={counts[k] ? k + ', ' + counts[k] + ' unread' : k}
                      aria-pressed={filter === k}
                      className={filter === k ? 'on' : ''}
                      key={k}
                      onClick={() => setFilter(k)}
                    >
                      <CategoryIcon name={k} />
                      {k}
                      {!!counts[k] && (
                        <span aria-hidden="true" className="unreadCount">
                          {Number(counts[k]) > 99 ? '99+' : counts[k]}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <Link className="proof" href="/check">
                  <ShieldCheck size={18} />
                  Check a forwarded message <ArrowUpRight size={16} />
                </Link>
                <div className="feedTitle">
                  <strong>
                    {examples ? 'Sample pins' : 'Active pins'} ·{' '}
                    {loadingFeed ? '…' : visible.length}
                  </strong>
                  <button className="link" onClick={toggleExamples}>
                    {examples ? 'Show live feed' : 'Explore samples'}
                  </button>
                </div>
              </div>
              <div className="feed">
                {visible.map((p) => (
                  <button
                    key={p.id}
                    className={'card ' + (hover === p.id ? 'highlight' : '')}
                    onMouseEnter={() => setHover(p.id)}
                    onMouseLeave={() => setHover('')}
                    onFocus={() => setHover(p.id)}
                    onBlur={() => setHover('')}
                    onClick={() => open(p)}
                  >
                    <Badge category={p.category} />
                    <div>
                      <strong>
                        {isQuestion(p) ? 'Question · ' : ''}
                        {p.sample || p.category}
                        {unread.has(p.id) && <span className="newPin">New</span>}
                      </strong>
                      <small>
                        {p.sample ? p.category : p.author ? 'Signed' : 'Guest'} ·{' '}
                        {(origin.distanceTo([p.lat, p.lon]) / 1000).toFixed(1)} km
                      </small>
                      <p>{p.text}</p>
                      <small>
                        {p.sample ? (
                          <>
                            <Layers size={13} />
                            Example
                          </>
                        ) : (
                          <>
                            <Clock3 size={13} />
                            {duration(p.expires - now)} · {p.replyCount || 0}{' '}
                            {isQuestion(p) ? 'answers' : 'replies'}
                          </>
                        )}
                      </small>
                    </div>
                    <ChevronRight size={17} />
                  </button>
                ))}
                {loadingFeed && <Skeleton label="Loading pins" />}
                {!visible.length && !loadingFeed && (
                  <div className="empty">
                    <Radio size={30} />
                    <h3>No pins here yet</h3>
                    <p>Try a wider area or share the first update.</p>
                    <button className="primary" onClick={add}>
                      Drop a pin
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
        <div className={'mapPane ' + (muted ? 'softMap' : '')}>
          <MapContainer
            ref={map}
            center={center}
            zoom={place === 'Choose area' ? 3 : 13}
            zoomControl={false}
            minZoom={3}
            maxZoom={18}
          >
            <View
              onMove={(p) => {
                setCenter(p);
                if (jumping.current) return;
                if (
                  (place === 'Choose area' && (map.current?.getZoom() || 0) >= 11) ||
                  (place === 'Near me' &&
                    fix &&
                    latLng(fix.point).distanceTo(p) > Math.max(fix.accuracy, 500)) ||
                  (networkArea && latLng(networkArea).distanceTo(p) > 30000) ||
                  (places[place] && latLng(places[place]).distanceTo(p) > 30000)
                ) {
                  setGeoError('');
                  setNetworkArea(null);
                  setPlace('Map area');
                }
              }}
            />
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              eventHandlers={{
                loading: () => setTilesLoading(true),
                load: () => setTilesLoading(false),
                tileerror: () => setTilesFailed(true),
                tileload: () => setTilesFailed(false),
              }}
            />
            {fix && (
              <>
                <Circle
                  center={fix.point}
                  radius={fix.accuracy}
                  interactive={false}
                  pathOptions={{ color: '#1476cc', weight: 1, fillOpacity: 0.13 }}
                />
                <CircleMarker
                  center={fix.point}
                  radius={9}
                  pathOptions={{ color: 'white', weight: 3, fillColor: '#1476cc', fillOpacity: 1 }}
                >
                  <Tooltip permanent direction="bottom" offset={[0, 12]} className="pinHint">
                    <b>You</b>
                    <span>±{fix.accuracy} m</span>
                  </Tooltip>
                </CircleMarker>
              </>
            )}
            {compose && placement === 'picked' && !busy && <PickSpot choose={chooseSpot} />}
            {compose && preview && (
              <>
                {!precise && (
                  <Rectangle
                    bounds={preview.bounds}
                    interactive={false}
                    pathOptions={{
                      color: '#147666',
                      weight: 2,
                      dashArray: '6 6',
                      fillOpacity: 0.12,
                    }}
                  />
                )}
                <PinMarker
                  key={placement === 'picked' ? key : placement}
                  dropping
                  title="Public pin preview"
                  position={preview.point}
                  pin={{ category, id: 'draft' }}
                  draggable={placement === 'picked' && !busy}
                  eventHandlers={{
                    dragend(e) {
                      const p = e.target.getLatLng().wrap();
                      chooseSpot([p.lat, p.lng]);
                    },
                  }}
                >
                  <Tooltip permanent direction="top" offset={[0, -48]} className="pinHint">
                    Public pin
                  </Tooltip>
                </PinMarker>
              </>
            )}
            {live && !compose && !live.sample && live.cell.length === 6 && (
              <Circle
                center={[live.lat, live.lon]}
                radius={550}
                pathOptions={{
                  color: topics[live.category].color,
                  weight: 1.5,
                  fillOpacity: 0.12,
                  dashArray: '5 6',
                }}
              />
            )}
            {(!compose && live ? [live] : compose ? [] : visible).map((p) => (
              <PinMarker
                key={p.id}
                position={[p.lat, p.lon]}
                pin={p}
                dropping={justPosted === p.id}
                active={live?.id === p.id || hover === p.id}
                zIndexOffset={hover === p.id ? 1000 : 0}
                title={p.category + ' · ' + (p.sample || p.id)}
                eventHandlers={{
                  click: () => {
                    if (live?.id !== p.id) open(p);
                    setMobileMap(false);
                    setPopup(true);
                    requestAnimationFrame(() => {
                      const box = document.querySelector<HTMLElement>('#conversation textarea');
                      box?.focus({ preventScroll: true });
                      document.querySelector('#conversation')?.scrollIntoView({ block: 'nearest' });
                    });
                  },
                  mouseover: () => setHover(p.id),
                  mouseout: () => setHover(''),
                }}
              >
                {(live || hover === p.id) && (
                  <Tooltip permanent direction="top" offset={[0, -56]} className="pinHint">
                    <b>
                      {p.sample || p.category}
                      {unread.has(p.id) && <span className="newPin">New</span>}
                    </b>
                    <span>{p.sample ? 'Example' : duration(p.expires - now)}</span>
                  </Tooltip>
                )}
              </PinMarker>
            ))}
          </MapContainer>
          {popup && live && !receipt?.hidden && (
            <div className="pinPopup" role="dialog" aria-label="Pin preview">
              <button
                className="popupClose"
                aria-label="Dismiss preview"
                onClick={() => setPopup(false)}
              >
                <X size={16} />
              </button>
              <strong>
                {isQuestion(live) ? 'Local question' : live.category} ·{' '}
                {live.sample ? 'Sample' : duration(expires)}
              </strong>
              <p>{live.text}</p>
              {!live.sample && !live.bundled && (
                <button
                  className="link"
                  onClick={() => {
                    setPopup(false);
                    setMobileMap(false);
                    const box = document.getElementById('conversation');
                    box?.scrollIntoView({ block: 'center' });
                    box?.querySelector('textarea')?.focus();
                  }}
                >
                  <MessageCircle size={16} />
                  {isQuestion(live) ? 'View answers' : 'Open discussion'}
                </button>
              )}
            </div>
          )}
          {geoError && (
            <button className="geoError" onClick={() => locate(compose ? 'pin' : 'browse')}>
              {geoError} <RefreshCw size={16} />
            </button>
          )}
          <div className="mapLabel">
            {locationBusy || tilesLoading ? (
              <LoaderCircle className="spin" size={17} aria-label="Loading map" />
            ) : (
              <Compass size={17} />
            )}
            {locationBusy
              ? 'Finding your location…'
              : compose
                ? placement === 'picked'
                  ? 'Tap to place your pin'
                  : placement === 'device'
                    ? 'Device location'
                    : 'Approximate area'
                : examples
                  ? fix
                    ? 'Sample pins · near you'
                    : reference
                      ? 'Samples around pin #' + reference.id
                      : 'Lagos · sample data'
                  : live
                    ? 'Pin #' + live.id + ' · ' + live.cell
                    : networkArea
                      ? 'Approximate area'
                      : fix && place === 'Near me'
                        ? 'Device accuracy ±' + fix.accuracy + ' m'
                        : place === 'Choose area'
                          ? 'Choose an area'
                          : loadingFeed
                            ? 'Loading pins…'
                            : 'Testnet · ' + visible.length + ' nearby'}
          </div>

          {tilesFailed && <div className="tileError">Map tiles unavailable · feed still works</div>}
          <button
            className="tone"
            aria-pressed={muted}
            title={muted ? 'Full color map' : 'Soft map'}
            aria-label={muted ? 'Full color map' : 'Soft map'}
            onClick={() => setMuted(!muted)}
          >
            <Contrast size={19} />
          </button>
          {live && !compose && (
            <button
              className="recenter"
              onClick={() =>
                map.current?.flyTo([live.lat, live.lon], live.cell.length > 6 ? 17 : 14, {
                  duration: 0.45,
                })
              }
            >
              <Locate size={17} />
              Center pin
            </button>
          )}
          <div className="controls">
            <button aria-label="Use my area" onClick={() => locate()}>
              {locationBusy ? <LoaderCircle className="spin" /> : <LocateFixed />}
            </button>
            <button aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
              <Plus />
            </button>
            <button aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
              <Minus />
            </button>
          </div>
          <button className="primary drop" onClick={compose ? switchView : add} disabled={blocked}>
            {compose ? 'Back to draft' : '+ Drop a pin'}
          </button>
        </div>
      </main>
      <button className="view" onClick={switchView}>
        {mobileMap ? <List size={17} /> : <MapIcon size={17} />}
        {mobileMap ? (compose ? 'Write' : 'Feed') : 'Map'}
      </button>
      {work && <Working work={work} />}
      {unfunded && !work && (
        <section className="working" role="alert">
          <strong>This wallet has no test XLM yet</strong>
          <p>
            Nothing was published. Stellar needs a small fee, so {short(unfunded)} needs test XLM
            first. It’s free and has no real value.
          </p>
          <div className="actions">
            <button className="primary" onClick={addFunds}>
              Get free test XLM
            </button>
            <button className="link" onClick={() => setUnfunded('')}>
              Not now
            </button>
          </div>
        </section>
      )}
      {notice && !work && !unfunded && (
        <button className="toast" role="status" onClick={() => setNotice('')}>
          {notice}
          <X size={16} />
        </button>
      )}
      {confirmedId && !notice && !work && (
        <a
          className="toast"
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
          href={'/map?pin=' + confirmedId}
        >
          <Check size={16} /> Testnet confirmed · View pin #{confirmedId} <ArrowUpRight size={16} />
        </a>
      )}
    </div>
  );
}
