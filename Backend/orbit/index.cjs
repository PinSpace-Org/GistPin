const { owner, revision, collect } = require('./lifecycle.cjs');
const store = require('./store.cjs');
const area = require('./area.cjs');
const { GeoService } = require('../dist/geo/geo.service');
const { Keypair, TransactionBuilder } = require('./sdk.cjs');
const { randomUUID } = require('node:crypto');
const express = require('express');
const path = require('node:path');
const chain = require('./chain.cjs');
// Real Testnet records shipped with the repository, so every fresh install has something to check.
const examples = [require('./browser-receipt.json'), require('./demo-receipt.json')].map((p) => ({
  ...p,
  bundled: true,
}));
const geo = new GeoService();
const MAX_ATTEMPTS = 5;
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
    (pin.receiptId || pin.id) === g.id &&
    pin.cell === g.cell &&
    chain.digest(pin) === g.hash &&
    pin.author === g.author &&
    (pin.created === undefined || pin.created === g.created) &&
    (pin.expires === undefined || pin.expires === g.expires) &&
    g.expires - g.created === pin.ttl
  );
}
function makeApp(file = path.join(__dirname, '../.orbit.sqlite'), connectionString) {
  const app = express();
  const db = store(file, connectionString);
  const question = (p) => (p.kind ? p.kind === 'question' : p.text.includes('?'));
  const closes = (p) =>
    p.resolved
      ? p.created
      : question(p)
        ? Math.max(p.expires, (p.originalCreated || p.created) + 604800)
        : p.expires;
  const all = async (includeHidden = false) => {
    const rows =
      await db.rows(`SELECT payload,(SELECT count(*) FROM replies WHERE pin=posts.id) AS n
       FROM posts WHERE state='ok' ORDER BY submitted DESC`);
    const hidden = new Set(
      includeHidden
        ? []
        : (await db.rows("SELECT pin FROM flags WHERE state='hidden'")).map((r) => r.pin),
    );
    return collect(rows.map((r) => ({ ...JSON.parse(r.payload), replyCount: Number(r.n) }))).filter(
      (p) => !hidden.has(p.id),
    );
  };
  const find = async (id) => (await all()).find((p) => p.id === id && !p.parent);
  const example = (id) => examples.find((p) => p.id === id);
  if (connectionString && process.env.VERCEL) app.set('trust proxy', 1);
  let queue = Promise.resolve();
  app.use(express.json({ limit: '24kb' }));
  app.use('/api', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST') {
      requireInput(req.body && typeof req.body === 'object');
      if (
        !req.is('application/json') ||
        (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
      )
        return res.sendStatus(403);
      if (req.path !== '/activity' && !(await db.allow(req.ip)))
        return res.status(429).json({ error: 'Please wait a minute before posting again.' });
    }
    next();
  });
  async function settle(tx) {
    const row = await db.one('SELECT * FROM posts WHERE tx=?', tx);
    requireInput(row, 'Unknown transaction.');
    const pin = JSON.parse(row.payload);
    const retry = await db.one('SELECT next FROM retries WHERE tx=?', tx);
    if (retry?.next) return settle(retry.next);
    if (retry)
      return Date.now() - row.submitted > 240000 ? { tx, failed: true } : { tx, pending: true };
    if (row.state === 'ok') return pin.root ? (await find(pin.root)) || { tx, failed: true } : pin;
    if (row.state !== 'pending') return { tx, failed: true };
    let id;
    try {
      id = await chain.receipt(tx);
    } catch (err) {
      if (err.message === 'Transaction failed') {
        chain.release(tx);
        return pin.author ? fail(tx) : resend(tx, pin);
      }
      throw err;
    }
    if (!id && Date.now() - row.submitted > 240000) return { tx, unknown: true };
    if (!id) return { tx, pending: true };
    chain.release(tx);
    const g = await chain.read(id);
    requireInput(verify({ ...pin, id }, g), 'Registry mismatch. Report withheld.');
    const result = { ...pin, ...g, tx, ...geo.decode(pin.cell) };
    await db.rows(
      "UPDATE posts SET state='ok',payload=?,id=? WHERE tx=?",
      JSON.stringify(result),
      id,
      tx,
    );
    return pin.root ? (await find(pin.root)) || { tx, failed: true } : result;
  }
  async function fail(tx) {
    await db.rows("UPDATE posts SET state='failed' WHERE tx=?", tx);
    await db.rows('UPDATE submissions SET predecessor=NULL WHERE tx=?', tx);
    return { tx, failed: true };
  }
  // The registry numbers pins in sequence, so when several posts share a ledger only the first
  // keeps the storage footprint it simulated. Guests are signed here, so rebuild and send again.
  async function resend(tx, pin) {
    const last = await db.one('SELECT attempt FROM retries WHERE next=?', tx);
    const attempt = (last?.attempt || 1) + 1;
    if (attempt > MAX_ATTEMPTS) return fail(tx);
    const claimed = await db.one(
      'INSERT INTO retries(tx,attempt) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING tx',
      tx,
      attempt,
    );
    if (!claimed) return { tx, pending: true };
    try {
      const again = await chain.prepare(pin, null);
      const hash = again.hash().toString('hex');
      await db.rows(
        "INSERT INTO posts VALUES(?,NULL,?,?,'pending')",
        hash,
        JSON.stringify(pin),
        Date.now(),
      );
      await db.rows('UPDATE submissions SET tx=? WHERE tx=?', hash, tx);
      await db.rows("UPDATE posts SET state='failed' WHERE tx=?", tx);
      await db.rows('UPDATE retries SET next=? WHERE tx=?', hash, tx);
      return send(again, hash);
    } catch (err) {
      console.warn('Resend failed. ' + err.message.slice(0, 160));
      await db.rows('DELETE FROM retries WHERE tx=? AND next IS NULL', tx);
      return fail(tx);
    }
  }
  async function send(tx, hash) {
    let sent;
    try {
      sent = await chain.server.sendTransaction(tx);
    } catch {
      return { tx: hash, pending: true };
    }
    if (!['PENDING', 'DUPLICATE'].includes(sent.status)) {
      chain.release(hash);
      await fail(hash);
      throw Error('Submission rejected');
    }
    return { tx: hash, pending: true };
  }
  async function submit(pin, tx, requestId, credential) {
    const hash = tx.hash().toString('hex');
    await db.rows(
      "INSERT INTO posts VALUES(?,NULL,?,?,'pending')",
      hash,
      JSON.stringify(pin),
      Date.now(),
    );
    const reserved = await db.one(
      'INSERT INTO submissions(tx, request_id,credential,predecessor) VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING tx',
      hash,
      requestId,
      credential,
      pin.root ? pin.root + ':' + pin.previous : null,
    );
    if (!reserved) {
      await db.rows("UPDATE posts SET state='failed' WHERE tx=?", hash);
      const prior = await db.one('SELECT tx FROM submissions WHERE request_id=?', requestId);
      if (prior) return { tx: prior.tx, pending: true };
      requireInput(false, 'An update already exists. Refresh or recover the previous transaction.');
    }
    return send(tx, hash);
  }
  app.post('/api/posts', async (req, res) => {
    const job = queue.then(async () => {
      const requestId = req.body.requestId || randomUUID();
      requireInput(typeof requestId === 'string' && /^[a-f0-9-]{36}$/i.test(requestId));
      const existing = await db.one('SELECT tx FROM submissions WHERE request_id=?', requestId);
      if (existing) return { tx: existing.tx, pending: true };
      if (req.body.signed) {
        const d = await db.take('post:' + req.body.token);
        requireInput(d, 'Wallet request expired. Try again.');
        const tx = TransactionBuilder.fromXDR(req.body.signed, chain.networkPassphrase);
        requireInput(
          tx.hash().toString('hex') === d.hash &&
            tx.signatures.some((s) =>
              Keypair.fromPublicKey(d.pin.author).verify(tx.hash(), s.signature()),
            ),
          'Signature does not match.',
        );

        if (d.pin.root) {
          const current = await find(d.pin.root);
          requireInput(
            current && !current.resolved && current.hash === d.pin.previous,
            'Pin changed. Start again.',
          );
        }
        const inherited = d.pin.root
          ? (
              await db.one(
                'SELECT credential FROM submissions WHERE tx=?',
                (await find(d.pin.root))?.tx,
              )
            )?.credential
          : null;
        return submit(d.pin, tx, requestId, inherited);
      }
      const parent = req.body.parent ? await find(req.body.parent) : null;
      if (req.body.parent) {
        requireInput(parent && !parent.resolved, 'Report not found.');
        const original = await chain.read(parent.receiptId || parent.id);
        requireInput(
          !original.hidden && verify(parent, original),
          'This report is no longer available.',
        );
      }
      let pin;
      if (req.body.root) {
        const prior = await find(req.body.root);
        const credential =
          prior &&
          (await db.one('SELECT credential FROM submissions WHERE tx=?', prior.tx))?.credential;
        pin = revision(req.body, prior, credential, requireInput);
        const record = await chain.read(prior.receiptId || prior.id);
        requireInput(!record.hidden && verify(prior, record), 'Prior receipt mismatch.');
      } else pin = parse(req.body, parent);
      const tx = await chain.prepare(pin, pin.author ? Keypair.fromPublicKey(pin.author) : null);
      if (pin.author) {
        const token = randomUUID();
        await db.save('post:' + token, { pin, hash: tx.hash().toString('hex') }, 150000);
        return { token, xdr: tx.toXDR(), network: chain.networkPassphrase };
      }
      const credential = pin.root
        ? (
            await db.one(
              'SELECT credential FROM submissions WHERE tx=?',
              (await find(pin.root))?.tx,
            )
          )?.credential
        : owner(req.body.ownerKey);
      return submit(pin, tx, requestId, credential);
    });
    queue = job.catch(() => {});
    res.json(await job);
  });
  require('./tips.cjs')(app, find, verify, requireInput, db);
  app.get('/api/area', (req, res) =>
    res.json(process.env.VERCEL ? area(req.headers) : { missing: true }),
  );
  app.get('/api/status/:tx', async (req, res) => res.json(await settle(req.params.tx)));
  app.get('/api/recover/:id', async (req, res) => {
    const prior = await db.one('SELECT tx FROM submissions WHERE request_id=?', req.params.id);
    res.json(prior || { missing: true });
  });
  require('./lookup.cjs')(app, all, examples, requireInput);
  require('./community.cjs')(app, db, all, find, requireInput);
  // Guest history is referenced by IDs saved on the posting browser. No guest directory.
  app.post('/api/timeline', async (req, res) => {
    const { ids = [], wallet } = req.body;
    requireInput(
      Array.isArray(ids) &&
        ids.length <= 500 &&
        ids.every((id) => typeof id === 'string' && /^\d+$/.test(id)),
    );
    const wanted = new Set(ids);
    res.json(
      (await all())
        .filter(
          (p) => !p.hidden && !p.parent && (wanted.has(p.id) || (wallet && p.author === wallet)),
        )
        .map((p) => ({ ...p, votes: [], replyCount: p.replyCount || 0 })),
    );
  });
  const thread = async (req) => {
    const p = await find(req.params.id);
    requireInput(p && !p.hidden, 'Conversation unavailable.');
    return p;
  };
  app.get('/api/thread/:id', async (req, res) => {
    const p = await thread(req);
    res.json({
      closes: closes(p),
      items: await db.rows(
        'SELECT id,body,created FROM replies WHERE pin=? ORDER BY id DESC',
        p.id,
      ),
    });
  });
  app.post('/api/thread/:id', async (req, res) => {
    const p = await thread(req);
    requireInput(closes(p) > Date.now() / 1000, 'Conversation closed.');
    const body = req.body.text;
    requireInput(
      typeof body === 'string' && body.trim().length > 0 && body.length <= 280,
      'Write a reply of 1–280 characters.',
    );
    const created = Math.floor(Date.now() / 1000);
    const row = await db.one(
      'INSERT INTO replies(pin,body,created) VALUES(?,?,?) RETURNING id',
      p.id,
      body.trim(),
      created,
    );
    res.json({ id: row.id, created, body: body.trim() });
  });
  app.get('/api/posts', async (req, res) => {
    const rows = await all(),
      votes = new Map();
    const bundled = example(req.query.pin);
    if (bundled && !(await db.one('SELECT id FROM posts WHERE id=?', bundled.id)))
      rows.push(bundled);
    for (const v of rows)
      if (v.parent && v.expires > Date.now() / 1000 && !v.hidden) {
        const key = v.parent + ':' + v.author;
        if (!votes.has(key)) votes.set(key, v);
      }
    res.json(
      rows
        .filter(
          (p) =>
            !p.parent &&
            !p.hidden &&
            ((!p.resolved && p.expires > Date.now() / 1000) || p.id === req.query.pin),
        )
        .map((p) => ({
          ...p,
          replyCount: p.replyCount || 0,
          votes: [...votes.values()]
            .filter((v) => v.parent === p.id && v.text.endsWith(p.hash))
            .map(({ category, author, tx, id }) => ({ category, author, tx, id })),
        })),
    );
  });
  app.get('/api/check/:id', async (req, res) => {
    const p = (await find(req.params.id)) || example(req.params.id);
    requireInput(p, 'This index has no matching post.');
    const g = await chain.read(p.receiptId || p.id);
    if (g.hidden) await db.rows("UPDATE posts SET state='hidden' WHERE id=?", p.id);
    res.json({ ...g, matches: verify(p, g), contract: chain.registry.contractId() });
  });
  app.use('/api', (err, req, res, _next) => {
    console.warn(err.message.slice(0, 160));
    res.status(err.status || 502).json({
      error:
        err.status === 400
          ? err.message
          : 'Stellar Testnet didn’t respond. Wait a moment and try again.',
      code: err.code === 'unfunded' ? err.code : undefined,
    });
  });
  if (!connectionString)
    app.use(express.static(path.join(__dirname, '../../Frontend/out'), { extensions: ['html'] }));
  return app;
}
if (require.main === module)
  makeApp().listen(3001, '127.0.0.1', () => console.log('GistPin • http://127.0.0.1:3001'));
module.exports = { makeApp, parse, verify };
