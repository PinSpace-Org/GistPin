import type { Pin, Topic } from './data';

export function revision(p: Pin) {
  return JSON.stringify([p.tx, p.replyCount ?? 0, p.votes.map((v) => v.id).sort()]);
}

export function feed(
  rows: Pin[],
  now: number,
  query: string,
  radius: number,
  distance: (p: Pin) => number,
  filter: Topic | 'All',
  seen: Record<string, string>,
) {
  const counts: Partial<Record<Topic | 'All', number>> = {};
  const unread = new Set<string>();
  const search = query.trim().toLowerCase();
  const visible = rows.filter((p) => {
    if (
      p.expires <= now ||
      ![p.text, p.category, p.sample, p.cell].join(' ').toLowerCase().includes(search) ||
      distance(p) > radius * 1000
    )
      return false;
    if (seen[p.id] !== revision(p)) {
      unread.add(p.id);
      counts[p.category] = (counts[p.category] ?? 0) + 1;
      counts.All = unread.size;
    }
    return filter === 'All' || filter === p.category;
  });
  return { counts, visible, unread };
}
