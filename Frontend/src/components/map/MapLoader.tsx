'use client';
import dynamic from 'next/dynamic';
import { Loading } from './Working';
const Map = dynamic(() => import('./Map'), {
  ssr: false,
  loading: () => (
    <div className="splash">
      <Loading>Opening the map…</Loading>
    </div>
  ),
});
export default function MapLoader() {
  return <Map />;
}
