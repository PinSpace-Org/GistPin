import test from 'node:test';
import assert from 'node:assert/strict';
import { pushpin } from '../src/components/map/pushpin.ts';
import { nearbySamples, samples } from '../src/components/map/data.ts';

test('pushpins lean both ways around the needle tip and stay stable across renders', () => {
  for (const pins of [
    samples,
    nearbySamples([0, 0]),
    Array.from({ length: 8 }, (_, i) => ({ id: String(i) })),
  ]) {
    const angles = pins.map(({ id }) => {
      const icon = pushpin('#008066', id);
      assert.equal(pushpin('#008066', id), icon);
      const angle = Number(decodeURIComponent(icon).match(/rotate\((-?\d+) 0 6\)/)[1]);
      assert.ok(Math.abs(angle) <= 15);
      return angle;
    });
    assert.ok(Math.min(...angles) < 0 && Math.max(...angles) > 0);
    assert.ok(new Set(angles).size >= 4);
  }
});
