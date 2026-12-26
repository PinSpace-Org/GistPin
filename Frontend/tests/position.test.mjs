import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPosition, locationHelp } from '../src/components/map/position.ts';
function device(...answers) {
  const asked = [];
  return {
    asked,
    getCurrentPosition(ok, fail, options) {
      asked.push(options);
      const answer = answers.shift();
      if (answer.code) fail(answer);
      else ok(answer);
    },
  };
}
const found = { coords: { latitude: 6.5, longitude: 3.4, accuracy: 900 } };
test('tries a rough position when the precise one is unavailable or times out', async () => {
  for (const code of [2, 3]) {
    const d = device({ code }, found);
    assert.equal(await findPosition(d, false), found);
    assert.deepEqual(
      d.asked.map((o) => o.enableHighAccuracy),
      [true, false],
    );
  }
});
test('does not ask again after location is blocked', async () => {
  const d = device({ code: 1 }, found);
  await assert.rejects(findPosition(d, false), { code: 1 });
  assert.equal(d.asked.length, 1);
});
test('placing a pin never uses a cached position', async () => {
  const d = device({ code: 2 }, found);
  await findPosition(d, true);
  assert.ok(d.asked.every((o) => o.maximumAge === 0));
});
test('explains the failure for the device in use', () => {
  assert.match(locationHelp({ code: 2 }, 'Macintosh'), /System Settings/);
  assert.match(locationHelp({ code: 2 }, 'Windows'), /location services/);
  assert.match(locationHelp({ code: 1 }, 'Macintosh'), /blocked/);
});
