const { test } = require('node:test');
const assert = require('node:assert/strict');
const { search, verdict, unwrap, similarity } = require('./lookup.cjs');
const { versions } = require('./lifecycle.cjs');
const { digest } = require('./chain.cjs');
const demo = require('./demo-receipt.json');
const now = demo.created + 60;
const judge = (text, pins = [demo], at = now) => {
  const found = search(text, pins);
  return found ? verdict(found, at) : 'unknown';
};
test('every version of a corrected pin reproduces its recorded digest', () => {
  const list = versions(demo);
  assert.equal(list.length, 2);
  for (const v of list) assert.equal(digest(v), v.hash);
});
test('names the version a forwarded message came from', () => {
  const [first] = demo.history;
  assert.equal(judge(demo.text), 'current');
  assert.equal(judge('  ' + demo.text.replaceAll(' ', '  ') + '\n'), 'current');
  assert.equal(judge(first.text), 'superseded');
  assert.equal(judge(demo.text, [demo], demo.expires + 1), 'expired');
  assert.equal(judge(demo.text, [{ ...demo, resolved: true }]), 'resolved');
  assert.equal(judge(demo.text.replace('Station', 'Harbour')), 'altered');
});
test('unrelated or very short messages do not reveal a pin', () => {
  assert.equal(judge('The library closes early on Friday because of a staff meeting.'), 'unknown');
  assert.equal(judge('Route 14'), 'unknown');
  assert.equal(similarity('Route 14', demo.text), 0);
});
test('a shared link selects its pin and is not compared as wording', () => {
  const shared = demo.text + '\nhttps://gistpin.vercel.app/map?pin=' + demo.id;
  assert.deepEqual(unwrap(shared), { id: demo.id, text: demo.text });
  assert.equal(judge(shared), 'current');
  assert.equal(judge(shared.replace('pin=' + demo.id, 'pin=999999')), 'unknown');
});
test('an exact match on a current pin wins over an older copy', () => {
  const old = { ...demo, id: '1', receiptId: '1', history: undefined, created: 1, expires: 2 };
  assert.equal(search(demo.text, [old, demo]).pin.id, demo.id);
  assert.equal(search(demo.text, [demo, old]).pin.id, demo.id);
});
