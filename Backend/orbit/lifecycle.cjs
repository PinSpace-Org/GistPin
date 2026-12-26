const { createHash } = require('node:crypto');
function owner(key) {
  if (typeof key === 'string' && /^[\da-f-]{36}$/i.test(key))
    return createHash('sha256').update(key).digest('hex');
  return null;
}
function revision(input, prior, credential, check) {
  check(prior && !prior.resolved, 'This pin is unavailable or resolved.');
  check(input.previous === prior.hash, 'This pin changed. Refresh before updating.');
  check(
    prior.author
      ? input.author === prior.author
      : credential && owner(input.ownerKey) === credential,
    'Only the original author can update this pin.',
  );
  check(['edit', 'correct', 'resolve'].includes(input.action), 'Choose an action.');
  check(
    typeof input.text === 'string' && input.text.trim().length && input.text.length <= 280,
    'Add a short update.',
  );
  const ttl = Math.floor(prior.expires - Date.now() / 1000);
  check(ttl > 30, 'The original pin has expired.');
  return {
    root: prior.id,
    previous: prior.hash,
    action: input.action,
    kind: prior.kind || (prior.text.includes('?') ? 'question' : 'update'),
    cell: prior.cell,
    category: prior.category,
    author: prior.author,
    ttl,
    text: input.text.trim(),
  };
}
function collect(rows) {
  const changes = new Map();
  for (const row of rows) if (row.root) changes.set(row.root + ':' + row.previous, row);
  return rows
    .filter((p) => !p.root)
    .map((p) => {
      if (p.parent) return p;
      const history = [];
      let current = p;
      while (changes.has(p.id + ':' + current.hash)) {
        history.push({
          id: current.id,
          text: current.text,
          tx: current.tx,
          action: current.action,
          created: current.created,
          hash: current.hash,
        });
        current = changes.get(p.id + ':' + current.hash);
      }
      if (current === p) return p;
      return {
        ...current,
        id: p.id,
        receiptId: current.id,
        originalKind: p.kind,
        originalCreated: p.created,
        originalExpires: p.expires,
        replyCount: p.replyCount,
        history,
        resolved: current.action === 'resolve',
      };
    });
}
// Rebuild every published wording of a collected pin, oldest first, ready to be digested.
function versions(pin) {
  const { category, cell, kind } = pin;
  const history = (pin.history || []).map((h, i) => ({
    ...h,
    category,
    cell,
    ...(i
      ? { kind, root: pin.id, previous: pin.history[i - 1].hash }
      : // Legacy pins had no kind. Their revisions infer one, so only claim it when it was signed.
        { kind: pin.originalKind }),
  }));
  return [...history, { ...pin, id: pin.receiptId || pin.id }];
}
module.exports = { owner, revision, collect, versions };
