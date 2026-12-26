const chain = require('./chain.cjs');
const { versions } = require('./lifecycle.cjs');

// Someone holding a forwarded message rarely has the pin it came from. Find the pin from the
// wording alone, say which version it is, and check that version against the registry.
const SIMILAR = 0.6;
const MIN_WORDS = 4;
const tidy = (text) => text.normalize('NFC').replace(/\s+/g, ' ').trim();
const words = (text) =>
  tidy(text)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];

// The Share button appends a link. Take the pin from it and compare only the wording.
function unwrap(input) {
  const id = input.match(/\/map\?pin=(\d+)/)?.[1];
  const text = input
    .split('\n')
    .filter((line) => !/\/map\?pin=\d+/.test(line))
    .join('\n');
  return { id, text: tidy(text) };
}
// Dice coefficient over repeated words. 1 means the same words, 0 means none shared.
function similarity(a, b) {
  const left = words(a),
    right = words(b);
  if (left.length < MIN_WORDS || right.length < MIN_WORDS) return 0;
  const counts = new Map();
  for (const w of left) counts.set(w, (counts.get(w) || 0) + 1);
  let shared = 0;
  for (const w of right)
    if (counts.get(w)) {
      counts.set(w, counts.get(w) - 1);
      shared++;
    }
  return (2 * shared) / (left.length + right.length);
}
function search(input, pins) {
  const { id, text } = unwrap(input);
  let best = null;
  for (const pin of pins) {
    if (id && pin.id !== id) continue;
    const list = versions(pin);
    list.forEach((version, index) => {
      const exact = tidy(version.text) === text;
      const score = exact ? 2 : similarity(text, version.text);
      const current = index === list.length - 1;
      const newer = best && (current === best.current ? pin.created > best.pin.created : current);
      if (score && (!best || score > best.score || (score === best.score && newer)))
        best = { pin, version, exact, score, current };
    });
  }
  if (!best || (!best.exact && best.score < SIMILAR && !id)) return null;
  return best;
}
function verdict({ pin, exact, current }, now) {
  if (!exact) return 'altered';
  if (!current) return 'superseded';
  if (pin.resolved) return 'resolved';
  return pin.expires > now ? 'current' : 'expired';
}
function install(app, all, examples, check) {
  app.post('/api/lookup', async (req, res) => {
    const { text } = req.body;
    check(
      typeof text === 'string' && text.trim().length > 0 && text.length <= 600,
      'Paste a message of up to 600 characters.',
    );
    const pins = (await all()).filter((p) => !p.parent && !p.hidden);
    const known = new Set(pins.map((p) => p.id));
    const found = search(text, [...pins, ...examples.filter((p) => !known.has(p.id))]);
    if (!found) return res.json({ verdict: 'unknown' });
    const { pin, version } = found;
    const record = await chain.read(version.id);
    if (record.hidden) return res.json({ verdict: 'unknown' });
    res.json({
      verdict: verdict(found, Date.now() / 1000),
      verified: record.hash === chain.digest(version) && record.cell === pin.cell,
      matched: { text: version.text, tx: version.tx, created: record.created },
      pin: {
        id: pin.id,
        text: pin.text,
        category: pin.category,
        created: pin.created,
        expires: pin.expires,
        resolved: !!pin.resolved,
        tx: pin.tx,
      },
    });
  });
}
module.exports = Object.assign(install, { search, verdict, unwrap, similarity });
