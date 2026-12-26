import { BusFront, ShieldAlert, CalendarDays, Utensils, UsersRound } from 'lucide-react';

export const topics = {
  Transit: { Icon: BusFront, color: '#2763d9', bg: '#eaf1ff' },
  Safety: { Icon: ShieldAlert, color: '#c84536', bg: '#ffebe6' },
  Events: { Icon: CalendarDays, color: '#b35127', bg: '#fff0e3' },
  Food: { Icon: Utensils, color: '#a85707', bg: '#fff1d8' },
  Community: { Icon: UsersRound, color: '#007e69', bg: '#dff7ef' },
};
export type Topic = keyof typeof topics;
export const isQuestion = (p: Pin) => (p.kind ? p.kind === 'question' : p.text.includes('?'));
export interface Pin {
  kind?: 'update' | 'question';
  replyCount?: number;
  resolved?: boolean;
  receiptId?: string;
  root?: string;
  previous?: string;
  action?: string;
  history?: {id:string;text:string;tx:string;action:string;created:number;hash:string}[];
  id: string;
  category: Topic;
  text: string;
  created: number;
  expires: number;
  lat: number;
  lon: number;
  cell: string;
  author: string | null;
  tx: string;
  hash: string;
  sample?: string;
  bundled?: boolean;
  votes: { category: string; author: string; tx: string; id: string }[];
}
export interface Check {
  matches: boolean;
  hidden: boolean;
  hash: string;
  contract: string;
  expires: number;
}
export const places: Record<string, [number, number]> = {
  Lagos: [6.506, 3.371],
  Abuja: [9.0765, 7.3986],
  Accra: [5.6037, -0.187],
  Nairobi: [-1.286, 36.817],
  London: [51.507, -0.128],
  'New York': [40.715, -74.006],
};
const examples: [Topic, string, string, number, number][] = [
  ['Transit', 'Yaba', 'Buses to CMS are picking up beside the market today.', 6.5092, 3.372],
  ['Food', 'Surulere', 'The suya stand near the stadium is open again.', 6.497, 3.359],
  [
    'Events',
    'University of Lagos',
    'Open-air film night by the lagoon. Bring a mat!',
    6.516,
    3.397,
  ],
  [
    'Community',
    'Alagomeji',
    'Book swap this afternoon. Drop a book and take one home.',
    6.501,
    3.382,
  ],
  ['Safety', 'Ojuelegba', 'Use the footbridge while the crossing is being repaired.', 6.511, 3.35],
];
export const samples: Pin[] = examples.map(([category, sample, text, lat, lon], i) => ({
  category,
  sample,
  text,
  lat,
  lon,
  id: 'example-' + i,
  created: 0,
  expires: Infinity,
  cell: '',
  tx: '',
  author: null,
  hash: '',
  votes: [],
}));
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(65000),
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('Local index unavailable. Start the full demo server.');
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(Error(data.error || 'Unable to reach the index.'), {
      status: res.status,
      code: data.code as string | undefined,
    });
  return data;
}
export async function fingerprint(p: Pin, text = p.text) {
  const data = new TextEncoder().encode(
    JSON.stringify(
      p.root
        ? ['gistpin:v3',p.root,p.previous,p.action,p.kind,p.cell,p.category,text]
        : p.kind
        ? ['gistpin:v2', p.kind, p.cell, p.category, text]
        : ['gistpin:v1', p.cell, p.category, text],
    ),
  );
  const bytes = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export const short = (s: string) => s.slice(0, 5) + '…' + s.slice(-5);
export const explorer = (tx: string) => 'https://stellar.expert/explorer/testnet/tx/' + tx;
export function duration(seconds: number) {
  if (seconds <= 0) return 'Expired';
  const mins = Math.ceil(seconds / 60);
  if (mins > 1440)
    return (
      Math.floor(mins / 1440) +
      'd ' +
      (Math.floor((mins % 1440) / 60) ? Math.floor((mins % 1440) / 60) + 'h ' : '') +
      'left'
    );
  return mins < 60
    ? mins + ' min left'
    : Math.floor(mins / 60) + 'h ' + (mins % 60 ? (mins % 60) + 'm ' : '') + 'left';
}

export function nearbySamples([lat, lon]: [number, number]): Pin[] {
  const labels: Record<Topic, [string, string]> = {
    Transit: ['Bus stop', 'The morning shuttle now stops by the main entrance.'],
    Food: ['Food stall', 'Fresh plantain and grilled corn are ready.'],
    Events: ['Outdoor cinema', 'Bring a blanket for the evening film screening.'],
    Community: ['Book swap', 'Bring a book and trade it for another one.'],
    Safety: ['Crossing', 'The new pedestrian crossing is open.'],
  };
  return samples.map((pin, index) => {
    const angle = (index * 2 * Math.PI) / samples.length;
    const [sample, text] = labels[pin.category];
    return {
      ...pin,
      id: 'nearby-' + pin.category,
      sample: 'Sample · ' + sample,
      text,
      lat: lat + (165 * Math.cos(angle)) / 111320,
      lon: lon + (165 * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180)),
    };
  });
}
