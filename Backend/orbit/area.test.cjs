const { test } = require('node:test');
const assert = require('node:assert/strict');
const area = require('./area.cjs');
const headers = (latitude, longitude) => ({
  'x-vercel-ip-latitude': latitude,
  'x-vercel-ip-longitude': longitude,
});
test('reads an approximate area and reports missing or invalid ones', () => {
  assert.deepEqual(area(headers('6.4474', '3.3903')), { lat: 6.4474, lon: 3.3903 });
  assert.deepEqual(area(headers('0', '0')), { lat: 0, lon: 0 });
  for (const bad of [{}, headers('', ''), headers('6.4'), headers('x', '3'), headers('91', '3')])
    assert.deepEqual(area(bad), { missing: true });
});
