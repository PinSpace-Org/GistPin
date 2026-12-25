const { DatabaseSync } = require('node:sqlite');
const { GeoService } = require('../dist/geo/geo.service');
const { Keypair, TransactionBuilder } = require('@stellar/stellar-sdk');
const { randomUUID } = require('node:crypto');
const express = require('express');
const path = require('node:path');
const chain = require('./chain.cjs');
const example = require('./browser-receipt.json');
const geo = new GeoService();
const topics = ['Transit', 'Safety', 'Events', 'Food', 'Community'];
function requireInput(ok, message = 'Check the report details.') {
  if (!ok) throw Object.assign(Error(message), { status: 400 });
}
function parse(input, parent) {
  const { category, text, ttl, lat, lon, author } = input;
  if (author) Keypair.fromPublicKey(author);
  if (parent) {
    requireInput(
      author && author !== parent.author && ['Confirm', 'Dispute'].includes(category),
      'Use a different wallet to respond.',
    );
    requireInput(parent.expires > Date.now() / 1000 + 30, 'That report has expired.');
    return {
      category,
      text: 'GistPin #' + parent.id + ' ' + parent.hash,
      cell: parent.cell,
      ttl: Math.floor(parent.expires - Date.now() / 1000),
      author,
      parent: parent.id,
    };
  }
  requireInput(
    topics.includes(category) &&
      typeof text === 'string' &&
      text.trim().length > 0 &&
      text.length <= 280,
  );
  requireInput([900, 3600, 21600, 86400, 259200, 604800].includes(ttl));
  requireInput(
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180,
  );
  requireInput(
    input.kind === undefined || ['update', 'question'].includes(input.kind),
    'Choose an update or question.',
  );
  const mode = input.placement ?? 'approximate';
  requireInput(['approximate', 'device', 'picked'].includes(mode), 'Invalid placement.');
  const precise = mode !== 'approximate';
  requireInput(!precise || input.sharePrecise === true, 'Confirm public precise placement.');
  return {
    category,
    text: text.trim(),
    ...(input.kind ? { kind: input.kind } : {}),
    ttl,
    cell: geo.encode(lat, lon, precise ? 11 : 6),
    author: author || null,
  };
}
function verify(pin, g) {
  return (
    pin.id === g.id &&
    pin.cell === g.cell &&
    chain.digest(pin) === g.hash &&
    pin.author === g.author &&
    (pin.created === undefined || pin.created === g.created) &&
    (pin.expires === undefined || pin.expires === g.expires) &&
    g.expires - g.created === pin.ttl
  );
}
function makeApp(file = path.join(__dirname, '../.orbit.sqlite')) {
  const app = express(),
    db = new DatabaseSync(file);
  db.exec(
    'CREATE TABLE IF NOT EXISTS posts (tx TEXT PRIMARY KEY, id TEXT UNIQUE, payload TEXT NOT NULL, submitted INTEGER, state TEXT)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY, pin TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS replies_thread ON replies(pin,id)',
  );
  const question = (p) => (p.kind ? p.kind === 'question' : p.text.includes('?'));
  const closes = (p) => (question(p) ? Math.max(p.expires, p.created + 604800) : p.expires);
  const count = db.prepare('SELECT count(*) AS n FROM replies WHERE pin=?');
  const all = () =>
    db
      .prepare("SELECT payload FROM posts WHERE state='ok' ORDER BY submitted DESC")
      .all()
      .map((r) => JSON.parse(r.payload));
  const find = (id) => all().find((p) => p.id === id && !p.parent);
  const drafts = new Map(),
    limits = new Map();
  let queue = Promise.resolve();
  app.use(express.json({ limit: '24kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST') {
      requireInput(req.body && typeof req.body === 'object');
      if (
        !req.is('application/json') ||
        (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
      )
        return res.sendStatus(403);
      const rate = limits.get(req.ip) || [];
      const recent = rate.filter((t) => t > Date.now() - 60000);
      if (recent.length >= 12)
        return res.status(429).json({ error: 'Please wait a minute before posting again.' });
      limits.set(req.ip, [...recent, Date.now()]);
    }
    next();
  });
  async function settle(tx) {
    const row = db.prepare('SELECT * FROM posts WHERE tx=?').get(tx);
    requireInput(row, 'Unknown transaction.');
    const pin = JSON.parse(row.payload);
    if (row.state === 'ok') return pin;
    if (row.state !== 'pending') return { tx, failed: true };
    let id;
    try {
      id = await chain.receipt(tx);
    } catch (err) {
      if (err.message === 'Transaction failed') return { tx, failed: true };
      throw err;
    }
    if (!id && Date.now() - row.submitted > 240000) return { tx, unknown: true };
    if (!id) return { tx, pending: true };
    const g = await chain.read(id);
    requireInput(verify({ ...pin, id }, g), 'Registry mismatch. Report withheld.');
    const result = { ...pin, ...g, tx, ...geo.decode(pin.cell) };
    db.prepare("UPDATE posts SET state='ok',payload=?,id=? WHERE tx=?").run(
      JSON.stringify(result),
      id,
      tx,
    );
    return result;
  }
  async function submit(pin, tx) {
    const hash = tx.hash().toString('hex');
    db.prepare("INSERT INTO posts VALUES(?,NULL,?,?,'pending')").run(
      hash,
      JSON.stringify(pin),
      Date.now(),
    );
    let sent;
    try {
      sent = await chain.server.sendTransaction(tx);
    } catch {
      return { tx: hash, pending: true };
    }
    if (!['PENDING', 'DUPLICATE'].includes(sent.status)) {
      db.prepare("UPDATE posts SET state='failed' WHERE tx=?").run(hash);
      throw Error('Submission rejected');
    }
    return { tx: hash, pending: true };
  }
  app.post('/api/posts', async (req, res) => {
    const job = queue.then(async () => {
      for (const [key, d] of drafts) if (d.until < Date.now()) drafts.delete(key);
      if (req.body.signed) {
        const d = drafts.get(req.body.token);
        requireInput(d, 'Wallet request expired. Try again.');
        const tx = TransactionBuilder.fromXDR(req.body.signed, chain.networkPassphrase);
        requireInput(
          tx.hash().equals(d.hash) &&
            tx.signatures.some((s) =>
              Keypair.fromPublicKey(d.pin.author).verify(tx.hash(), s.signature()),
            ),
          'Signature does not match.',
        );
        drafts.delete(req.body.token);
        return submit(d.pin, tx);
      }
      const parent = req.body.parent ? find(req.body.parent) : null;
      if (req.body.parent) {
        requireInput(parent, 'Report not found.');
        const original = await chain.read(parent.id);
        requireInput(
          !original.hidden && verify(parent, original),
          'This report is no longer available.',
        );
      }
      const pin = parse(req.body, parent);
      const tx = await chain.prepare(pin, pin.author ? Keypair.fromPublicKey(pin.author) : null);
      if (pin.author) {
        const token = randomUUID();
        drafts.set(token, { pin, hash: tx.hash(), until: Date.now() + 150000 });
        return { token, xdr: tx.toXDR(), network: chain.networkPassphrase };
      }
      return submit(pin, tx);
    });
    queue = job.catch(() => {});
    res.json(await job);
  });
  require('./tips.cjs')(app, find, verify, requireInput);
  app.get('/api/status/:tx', async (req, res) => res.json(await settle(req.params.tx)));
  // Guest history is referenced by IDs saved on the posting browser. No guest directory.
  app.post('/api/timeline', (req, res) => {
    const { ids = [], wallet } = req.body;
    requireInput(
      Array.isArray(ids) &&
        ids.length <= 500 &&
        ids.every((id) => typeof id === 'string' && /^\d+$/.test(id)),
    );
    const wanted = new Set(ids);
    res.json(
      all()
        .filter(
          (p) => !p.hidden && !p.parent && (wanted.has(p.id) || (wallet && p.author === wallet)),
        )
        .map((p) => ({ ...p, votes: [], replyCount: count.get(p.id).n })),
    );
  });
  const thread = (req) => {
    const p = find(req.params.id);
    requireInput(p && !p.hidden, 'Conversation unavailable.');
    return p;
  };
  app.get('/api/thread/:id', (req, res) => {
    const p = thread(req);
    res.json({
      closes: closes(p),
      items: db
        .prepare('SELECT id,body,created FROM replies WHERE pin=? ORDER BY id DESC')
        .all(p.id),
    });
  });
  app.post('/api/thread/:id', (req, res) => {
    const p = thread(req);
    requireInput(closes(p) > Date.now() / 1000, 'Conversation closed.');
    const body = req.body.text;
    requireInput(
      typeof body === 'string' && body.trim().length > 0 && body.length <= 280,
      'Write a reply of 1–280 characters.',
    );
    const created = Math.floor(Date.now() / 1000);
    const row = db
      .prepare('INSERT INTO replies(pin,body,created) VALUES(?,?,?)')
      .run(p.id, body.trim(), created);
    res.json({ id: row.lastInsertRowid, created, body: body.trim() });
  });
  app.get('/api/posts', (req, res) => {
    const rows = all(),
      votes = new Map();
    if (
      req.query.pin === example.id &&
      !db.prepare('SELECT id FROM posts WHERE id=?').get(example.id)
    )
      rows.push(example);
    for (const v of rows)
      if (v.parent && v.expires > Date.now() / 1000 && !v.hidden) {
        const key = v.parent + ':' + v.author;
        if (!votes.has(key)) votes.set(key, v);
      }
    res.json(
      rows
        .filter(
          (p) =>
            !p.parent && !p.hidden && (p.expires > Date.now() / 1000 || p.id === req.query.pin),
        )
        .map((p) => ({
          ...p,
          replyCount: count.get(p.id).n,
          votes: [...votes.values()]
            .filter((v) => v.parent === p.id)
            .map(({ category, author, tx, id }) => ({ category, author, tx, id })),
        })),
    );
  });
  app.get('/api/check/:id', async (req, res) => {
    const p = find(req.params.id) || (req.params.id === example.id ? example : null);
    requireInput(p, 'This index has no matching post.');
    const g = await chain.read(p.id);
    if (g.hidden) db.prepare("UPDATE posts SET state='hidden' WHERE id=?").run(p.id);
    res.json({ ...g, matches: verify(p, g), contract: chain.registry.contractId() });
  });
  app.use('/api', (err, req, res, _next) => {
    console.warn(err.message.slice(0, 160));
    res.status(err.status || 502).json({
      error:
        err.status === 400
          ? err.message
          : 'Testnet unavailable. Check wallet funding, connection and posting cooldown.',
    });
  });
  app.use(express.static(path.join(__dirname, '../../Frontend/out'), { extensions: ['html'] }));
  return app;
}
if (require.main === module)
  makeApp().listen(3001, '127.0.0.1', () => console.log('GistPin • http://127.0.0.1:3001'));
module.exports = { makeApp, parse, verify };
