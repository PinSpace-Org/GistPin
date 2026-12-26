const { timingSafeEqual } = require('node:crypto');
function install(app, db, all, find, check) {
  app.post('/api/report/:id', async (req, res) => {
    const pin = await find(req.params.id);
    check(
      pin &&
        [
          'Spam',
          'Harassment',
          'False information',
          'Private information',
          'Dangerous content',
        ].includes(req.body.reason),
      'Choose a reason for an available pin.',
    );
    await db.rows(
      `INSERT INTO flags(pin,reason,state,created) VALUES(?,?,'open',?)
    ON CONFLICT(pin) DO UPDATE SET state='open',reason=excluded.reason,created=excluded.created WHERE flags.state='dismissed'`,
      pin.id,
      req.body.reason,
      Date.now(),
    );
    res.json({ reported: true });
  });
  app.post('/api/review', async (req, res) => {
    const secret = Buffer.from(process.env.GISTPIN_REVIEW_KEY || '');
    const provided = Buffer.from(req.headers.authorization || '');
    if (
      secret.length < 32 ||
      secret.length !== provided.length ||
      !timingSafeEqual(secret, provided)
    )
      return res.status(403).json({ error: 'Reviewer access required.' });
    const { id, state } = req.body;
    if (state) {
      check(['hidden', 'dismissed'].includes(state) && typeof id === 'string');
      await db.rows('UPDATE flags SET state=? WHERE pin=?', state, id);
    }
    const pins = await all(true);
    const reports = (await db.rows('SELECT * FROM flags ORDER BY created DESC LIMIT 150')).map(
      (row) => ({ ...row, text: pins.find((p) => p.id === row.pin)?.text }),
    );
    res.json({
      reports,
      study: await db.rows('SELECT choice,elapsed,confidence,note FROM studies'),
    });
  });
  app.post('/api/study', async (req, res) => {
    const { id, choice, elapsed, confidence, note, consent } = req.body;
    check(
      consent === true &&
        typeof id === 'string' &&
        /^[a-f0-9-]{36}$/.test(id) &&
        ['market', 'library', 'unsure'].includes(choice) &&
        Number.isInteger(elapsed) &&
        elapsed > 0 &&
        elapsed < 3600000 &&
        [1, 2, 3, 4, 5].includes(confidence) &&
        typeof note === 'string' &&
        note.length <= 240,
    );
    await db.rows(
      'INSERT INTO studies VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
      id,
      choice,
      elapsed,
      confidence,
      note.trim(),
    );
    res.json({ saved: true });
  });
  app.post('/api/activity', async (req, res) => {
    const { ids, wallet } = req.body;
    check(Array.isArray(ids) && ids.length <= 250 && ids.every((i) => typeof i === 'string'));
    const pins = await all();
    const mine = new Map(
      pins
        .filter((p) => !p.parent && (ids.includes(p.id) || (wallet && p.author === wallet)))
        .map((p) => [p.id, p]),
    );
    if (!mine.size) return res.json([]);
    const events = [];
    function add(key, pin, label, time, body, tx) {
      if (mine.has(pin))
        events.push({ key, pin, label, time, body: body || mine.get(pin).text, tx });
    }
    for (const v of pins)
      if (v.parent)
        add(
          'v' + v.id,
          v.parent,
          v.category === 'Confirm' ? 'Confirmation' : 'Dispute',
          v.created,
          undefined,
          v.tx,
        );
    const placeholders = [...mine.keys()].map(() => '?').join(',');
    for (const r of await db.rows(
      'SELECT * FROM replies WHERE pin IN (' + placeholders + ') ORDER BY id DESC LIMIT 100',
      ...mine.keys(),
    ))
      add('r' + r.id, r.pin, 'Reply', r.created, r.body);
    for (const t of await db.rows(
      'SELECT * FROM gratuities WHERE confirmed=1 AND pin IN (' +
        placeholders +
        ') ORDER BY created DESC LIMIT 100',
      ...mine.keys(),
    ))
      add('t' + t.tx, t.pin, 'Tip · 0.1 test XLM', Math.floor(t.created / 1000), undefined, t.tx);
    res.json(events.sort((a, b) => b.time - a.time).slice(0, 100));
  });
}
module.exports = install;
