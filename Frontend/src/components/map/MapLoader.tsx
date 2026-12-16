'use client'; // This marks the component as a Client Component

import dynamic from 'next/dynamic';
const Map = dynamic(() => import('@/components/map/Map'), {
  loading: () => <p>Map is loading...</p>,
  ssr: false,
});

export default function MapLoader() {
  return <Map />;
}
