import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, chair, curator, other, exec, inquiry;
const send = (who, from, extra = {}) => db.as(who, async ({ one }) => (await one('select record_portal_mail($1,$2,$3,$4,$5,$6,$7,$8) id',
  [from, extra.to ?? ['a@gmail.com'], extra.cc ?? [], extra.bcc ?? [], extra.subject ?? 'Hello', 'Body', false, extra.inquiry ?? null])).id);
before(async () => {
  db = await createDb(); chair = await db.member('chairman'); curator = await db.member('curator', 'marketing'); other = await db.member('curator', 'talks');
  exec = await db.member('executive', 'media_design');
  await db.q(`update mail_senders set owner_id = $1 where address = 'kareem.roshdy@tedxguc.org'`, [curator]);
  inquiry = (await db.one(`insert into inquiries(kind,name,email,message,consent_at) values ('contact','Sara','sara@gmail.com','Hi',now()) returning id`)).id;
});

test('shared addresses for the Chairman and Curators; a personal one only for its owner', async () => {
  await send(chair, 'noreply@tedxguc.org'); await send(other, 'tickets@tedxguc.org');
  await send(curator, 'kareem.roshdy@tedxguc.org');
  await rejects(send(other, 'kareem.roshdy@tedxguc.org'), /not_allowed/);
  await rejects(send(exec, 'noreply@tedxguc.org'), /not_allowed/);
  await rejects(send(chair, 'anything@tedxguc.org'), /not_allowed/);
  const mine = await db.as(other, ({ q }) => q('select address from mail_senders order by address'));
  assert.ok(!mine.some((r) => r.address === 'kareem.roshdy@tedxguc.org'));
});

test('recipients are checked, and answering a message marks it handled', async () => {
  await rejects(send(chair, 'noreply@tedxguc.org', { to: [] }), /invalid_recipients/);
  await rejects(send(chair, 'noreply@tedxguc.org', { to: ['not-an-email'] }), /invalid_recipients/);
  await rejects(send(chair, 'noreply@tedxguc.org', { bcc: Array.from({ length: 50 }, (_, i) => `x${i}@gmail.com`) }), /invalid_recipients/);
  await send(chair, 'noreply@tedxguc.org', { to: ['sara@gmail.com'], inquiry: inquiry });
  assert.equal((await db.one('select status from inquiries where id=$1', [inquiry])).status, 'handled');
});

test('personal mail stays private to its owner and the Chairman', async () => {
  const id = await send(curator, 'kareem.roshdy@tedxguc.org', { subject: 'Private' });
  const sees = async (who) => (await db.as(who, ({ q }) => q('select id from mail_messages where id=$1', [id]))).length;
  assert.equal(await sees(curator), 1); assert.equal(await sees(chair), 1); assert.equal(await sees(other), 0); assert.equal(await sees(exec), 0);
});

test('a reply is matched to the email sent to that person and seen by the same people', async () => {
  const out = await send(curator, 'kareem.roshdy@tedxguc.org', { to: ['ali@gmail.com'], subject: 'Interview' });
  const rec = (rid, from) => db.as('service', async ({ one }) => (await one('select record_mail_reply($1,$2,$3,$4,$5,now()) id', [rid, from, ['replies@in.tedxguc.org'], 'Re: Interview', 'Thanks!'])).id);
  const r = await rec('rs-1', 'Ali <ALI@gmail.com>');
  assert.equal((await db.one('select reply_to_id from mail_messages where id=$1', [r])).reply_to_id, out);
  assert.equal(await rec('rs-1', 'Ali <ali@gmail.com>'), undefined === null ? 0 : null);
  const sees = async (who, id) => (await db.as(who, ({ q }) => q('select id from mail_messages where id=$1', [id]))).length;
  assert.equal(await sees(curator, r), 1); assert.equal(await sees(other, r), 0); assert.equal(await sees(chair, r), 1);
  const stray = await rec('rs-2', 'stranger@gmail.com');
  assert.equal(await sees(chair, stray), 1); assert.equal(await sees(curator, stray), 0);
  await db.as(curator, ({ q }) => q('update mail_messages set read_at=now() where id=$1', [r]));
  assert.ok((await db.one('select read_at from mail_messages where id=$1', [r])).read_at);
  await rejects(db.as('anon', ({ q }) => q("select record_mail_reply('x','a@b.co','{}','s','b',now())")), /permission denied/);
});
