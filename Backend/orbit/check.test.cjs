const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, verify } = require('./index.cjs');
const { digest } = require('./chain.cjs');
const input = { category: 'Safety', lat: 6.5244, lon: 3.3792, text: '  Example  ', ttl: 900 };
test('reduces position to a 6-character cell and drops raw coordinates', () => {
  assert.deepEqual(parse(input), {
    cell: 's14mhg',
    category: 'Safety',
    author: null,
    text: 'Example',
    ttl: 900,
  });
});
test('rejects empty, invalid or oversized reports', () => {
  for (const bad of [
    { lat: null },
    { lon: 181 },
    { text: ' ' },
    { text: 'z'.repeat(281) },
    { category: 'Confirm' },
    { ttl: -1 },
  ])
    assert.throws(() => parse({ ...input, ...bad }));
});
test('content, category, area, author, ID and lifetime must all match', () => {
  const p = { ...parse(input), id: '4' };
  const g = { ...p, created: 200, expires: 1100, hash: digest(p) };
  assert.ok(verify(p, g));
  for (const bad of [
    { text: 'Different' },
    { cell: 's14mha' },
    { category: 'Events' },
    { author: 'forged' },
    { id: '42' },
    { ttl: 3600 },
  ])
    assert.equal(verify({ ...p, ...bad }, g), false);
});
test('a guest cannot cast a wallet response', () => {
  assert.throws(() => parse({ category: 'Dispute' }, { id: '1', expires: Infinity }));
});

test('detects a shifted expiry or timestamp on an archived report', () => {
  const original = require('./browser-receipt.json');
  assert.ok(verify(original, original));
  assert.equal(verify({ ...original, expires: original.expires + 1 }, original), false);
  assert.equal(verify({ ...original, created: original.created + 1 }, original), false);
});
test('only explicit consent permits a precise public point', () => {
  const { GeoService } = require('../dist/geo/geo.service');
  const geo = new GeoService();
  for (const placement of ['device', 'picked']) {
    assert.throws(() => parse({ ...input, placement }));
    const point = parse({ ...input, placement, sharePrecise: true });
    assert.equal(point.cell.length, 11);
    const { lat, lon } = geo.decode(point.cell);
    assert.ok(Math.hypot(lat - input.lat, lon - input.lon) * 111320 < 0.12);
  }
  assert.throws(() => parse({ ...input, placement: 'random', sharePrecise: true }));
  assert.equal(parse({ ...input, sharePrecise: true }).cell.length, 6);
});
