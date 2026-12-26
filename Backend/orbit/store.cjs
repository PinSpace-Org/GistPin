// SQLite stays local. The hosted app shares a dedicated PostgreSQL database.
function store(file, connectionString) {
  const hosted = Boolean(connectionString);
  const db = hosted
    ? new (require('pg').Pool)({
        connectionString,
        max: 3,
        idleTimeoutMillis: 5000,
        connectionTimeoutMillis: 10000,
      })
    : new (require('node:sqlite').DatabaseSync)(file);
  const schema = `
    CREATE TABLE IF NOT EXISTS posts (tx TEXT PRIMARY KEY, id TEXT UNIQUE, payload TEXT NOT NULL, submitted BIGINT, state TEXT);
    CREATE TABLE IF NOT EXISTS replies (id ${hosted ? 'SERIAL' : 'INTEGER'} PRIMARY KEY, pin TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS replies_thread ON replies(pin,id);
    CREATE TABLE IF NOT EXISTS request_limits (bucket TEXT PRIMARY KEY, deadline BIGINT NOT NULL, hits INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS submissions (tx TEXT PRIMARY KEY, request_id TEXT UNIQUE, credential TEXT, predecessor TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS retries (tx TEXT PRIMARY KEY, next TEXT, attempt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS flags (pin TEXT PRIMARY KEY, reason TEXT NOT NULL, state TEXT NOT NULL, created BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS gratuities (tx TEXT PRIMARY KEY, pin TEXT NOT NULL, created BIGINT NOT NULL, confirmed INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS studies (id TEXT PRIMARY KEY, choice TEXT, elapsed INTEGER, confidence INTEGER, note TEXT);
    CREATE TABLE IF NOT EXISTS drafts (token TEXT PRIMARY KEY, body TEXT NOT NULL, expires BIGINT NOT NULL);
  `;
  if (!hosted) db.exec(schema);
  let ready;
  async function rows(sql, ...params) {
    if (!hosted) return db.prepare(sql).all(...params);
    ready ??= db
      .query('BEGIN; SELECT pg_advisory_xact_lock(517324); ' + schema + ' COMMIT;')
      .catch((e) => {
        ready = null;
        throw e;
      });
    await ready;
    let i = 0;
    return (
      await db.query(
        sql.replace(/\?/g, () => '$' + ++i),
        params,
      )
    ).rows;
  }
  async function one(...args) {
    return (await rows(...args))[0];
  }
  async function save(token, body, ttl) {
    await rows('DELETE FROM drafts WHERE expires < ?', Date.now());
    await rows('INSERT INTO drafts VALUES(?,?,?)', token, JSON.stringify(body), Date.now() + ttl);
  }
  async function take(token) {
    if (typeof token !== 'string') return;
    const result = await one(
      'DELETE FROM drafts WHERE token=? AND expires>=? RETURNING body',
      token,
      Date.now(),
    );
    return result && JSON.parse(result.body);
  }
  async function allow(ip) {
    const now = Date.now();
    const bucket = require('node:crypto').createHash('sha256').update(String(ip)).digest('hex');
    await rows('DELETE FROM request_limits WHERE deadline <= ?', now);
    const result = await one(
      `INSERT INTO request_limits(bucket,deadline,hits) VALUES(?,?,1)
      ON CONFLICT(bucket) DO UPDATE SET hits = request_limits.hits + 1 RETURNING hits`,
      bucket,
      now + 60000,
    );
    return result.hits <= 12;
  }
  return { rows, one, save, take, allow };
}
module.exports = store;
