'use client';
import dynamic from 'next/dynamic';
const Map = dynamic(() => import('./Map'), {
  ssr: false,
  loading: () => <div className="splash">Opening GistPin…</div>,
});
export default function MapLoader() {
  return <Map />;
}
