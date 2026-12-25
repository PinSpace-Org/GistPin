import test from 'node:test';
import assert from 'node:assert/strict';
import { feed, revision } from '../src/components/map/activity.ts';
import { topics, samples } from '../src/components/map/data.ts';

const view = (rows, seen = {}, filter = 'All') => feed(rows, 100, '', 5, () => 100, filter, seen);

for (const category of Object.keys(topics)) {
  test(category + ' updates both its badge and All after opening and replying', () => {
    const pin = samples.find((p) => p.category === category);
    const first = view(samples, {}, category);
    assert.deepEqual(first.visible, [pin]);
    assert.equal(first.counts.All, 5);
    assert.equal(first.counts[category], 1);
    const seen = JSON.parse(JSON.stringify({ [pin.id]: revision(pin) }));
    const opened = view(samples, seen, category);
    assert.equal(opened.counts.All, 4);
    assert.equal(opened.counts[category], undefined);
    assert.equal(opened.unread.has(pin.id), false);
    const updated = view(
      samples.map((p) => (p === pin ? { ...p, replyCount: 3 } : p)),
      seen,
    );
    assert.equal(updated.counts.All, 5);
    assert.equal(updated.counts[category], 1);
    assert.ok(updated.unread.has(pin.id));
  });
}
test('All excludes expired, distant and unmatched pins even with another category selected', () => {
  const rows = samples.map((p, i) => ({
    ...p,
    text: i === 3 ? 'other' : 'hello',
    expires: i === 0 ? 100 : 101,
  }));
  const result = feed(
    rows,
    100,
    ' HELLO ',
    5,
    (p) => (p === rows[1] ? 5001 : 5000),
    rows[0].category,
    {},
  );
  assert.deepEqual(result.visible, []);
  assert.deepEqual(result.counts, { All: 2, [rows[2].category]: 1, [rows[4].category]: 1 });
});
test('multiple pins, changed votes and zero unread', () => {
  const p = { ...samples[0], votes: [{ id: '2' }, { id: '1' }] };
  const q = { ...p, id: 'second' };
  assert.equal(view([p, q]).counts[p.category], 2);
  const seen = { [p.id]: revision(p), [q.id]: revision(q) };
  assert.deepEqual(view([{ ...p, votes: [...p.votes].reverse() }, q], seen).counts, {});
  assert.equal(view([{ ...p, votes: [{ id: '3' }] }, q], seen).counts.All, 1);
});

test('nearby preview places one example per category around the device', async () => {
  const { nearbySamples } = await import('../src/components/map/data.ts');
  const pins = nearbySamples([51, 1]);
  assert.deepEqual(pins.map((p) => p.category).sort(), Object.keys(topics).sort());
  for (const p of pins) {
    const meters = 111320 * Math.hypot(p.lat - 51, (p.lon - 1) * Math.cos((51 * Math.PI) / 180));
    assert.ok(p.sample && Math.abs(meters - 165) < 1);
  }
});
