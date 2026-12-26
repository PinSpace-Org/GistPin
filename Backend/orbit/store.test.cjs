const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store.cjs');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
test('separate app instances share one-time wallet drafts and request limits', async (t) => {
  const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'gistpin-storage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db.sqlite');
  const a = store(file),
    b = store(file);
  await a.save('post:sample', { hash: 'sample' }, 60000);
  assert.equal(await b.take('tip:sample'), undefined);
  assert.deepEqual(await b.take('post:sample'), { hash: 'sample' });
  assert.equal(await a.take('post:sample'), undefined);
  await a.save('expired', {}, -1000);
  assert.equal(await b.take('expired'), undefined);
  for (let i = 0; i < 12; i++) assert.equal(await a.allow('client'), true);
  assert.equal(await b.allow('client'), false);
  assert.equal(await b.allow('another'), true);
});
