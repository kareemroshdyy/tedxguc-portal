import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db;
const add = (n, priority = 1) => db.q(`insert into email_queue(payload, priority) select jsonb_build_object('n', g), $2 from generate_series(1, $1::int) g`, [n, priority]);
const claim = () => db.as('service', async ({ one }) => (await one('select claim_emails() r')).r);
const finish = (id, outcome) => db.as('service', ({ q }) => q('select finish_email($1,$2,$3)', [id, outcome, 'x']));
const nextSecond = () => db.q(`update email_queue_state set next_claim_at = now() - interval '1 second'`);
before(async () => { db = await createDb(); });

test('members and guests cannot read or run the queue', async () => {
  const chair = await db.member('chairman');
  for (const who of ['anon', chair]) {
    await rejects(db.as(who, ({ q }) => q('select * from email_queue')), /permission denied/);
    await rejects(db.as(who, ({ q }) => q('select claim_emails()')), /permission denied/);
  }
});

test('4 at a time with a pause, codes first, none handed out twice', async () => {
  await add(20); await add(1, 0);
  const first = await claim();
  assert.equal(first.emails.length, 4);
  const top = await db.one(`select status from email_queue where priority = 0`);
  assert.equal(top.status, 'sending');
  const again = await claim();
  assert.equal(again.emails.length, 0); assert.equal(again.busy, true);
  const ids = new Set(first.emails.map((e) => e.id));
  for (const want of [4, 4, 4, 4, 1, 0]) {
    await nextSecond();
    const r = await claim();
    assert.equal(r.emails.length, want);
    r.emails.forEach((e) => { assert.ok(!ids.has(e.id)); ids.add(e.id); });
  }
  assert.equal(ids.size, 21);
  for (const id of ids) await finish(id, 'sent');
  assert.equal((await db.one(`select count(*)::int c from email_queue where status = 'sent' and payload is null`)).c, 21);
});

test('daily limit pauses the queue until the next UTC day and keeps the email', async () => {
  await add(1); await nextSecond();
  const [e] = (await claim()).emails;
  await finish(e.id, 'daily_quota');
  await nextSecond();
  assert.equal((await claim()).emails.length, 0);
  const s = await db.one(`select paused_until > now() as later, paused_until <= now() + interval '24 hours 2 minutes' as soon from email_queue_state`);
  assert.ok(s.later && s.soon);
  await db.q(`update email_queue_state set paused_until = now() - interval '1 second'`);
  assert.equal((await claim()).emails[0].id, e.id);
  await finish(e.id, 'sent');
});

test('temporary errors retry later and give up after 8 tries; old codes expire', async () => {
  await add(1); await nextSecond();
  const [e] = (await claim()).emails;
  await finish(e.id, 'retry'); await nextSecond();
  assert.equal((await claim()).emails.length, 0);
  await db.q(`update email_queue set attempts = 8 where id = $1`, [e.id]);
  await finish(e.id, 'retry');
  assert.equal((await db.one('select status from email_queue where id = $1', [e.id])).status, 'failed');
  await db.q(`insert into email_queue(payload, expires_at) values ('{}', now() - interval '1 minute')`);
  await nextSecond();
  assert.equal((await claim()).emails.length, 0);
  assert.equal((await db.one(`select count(*)::int c from email_queue where status = 'expired'`)).c, 1);
});
