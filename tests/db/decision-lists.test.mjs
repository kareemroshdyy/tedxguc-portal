import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, cycle, md, cc, coach, chair, mdExec, ccExec, coachExec, mktCurator, n = 0;
const app = async (teams) => { n++; return (await db.one(`insert into applications(cycle_id,applicant_name,applicant_email,applicant_phone,team_choices,status_token_hash,consent_at,stage)
  values ($1,'Person ${n}','p${n}@gmail.com','+2010${String(n).padStart(8, '0')}',$2,'h${n}',now(),'interview') returning id`, [cycle, teams])).id; };
const decide = (who, id, d, team = null, note = '') => db.as(who, ({ q }) => q('select set_application_decision($1,$2,$3,$4)', [id, d, team, note]));
const row = (id) => db.one('select stage, decision, decision_team_id, rejection_notified_at from applications where id=$1', [id]);
before(async () => {
  db = await createDb(); chair = await db.member('chairman');
  md = await db.team('media_design'); cc = await db.team('campaigns_copyrights'); coach = await db.team('coaching');
  mdExec = await db.member('executive', 'media_design'); ccExec = await db.member('executive', 'campaigns_copyrights');
  coachExec = await db.member('executive', 'coaching'); mktCurator = await db.member('curator', 'marketing');
  cycle = (await db.one(`insert into recruitment_cycles(name,opens_at,closes_at) values ('Round',now()-interval '5 day',now()+interval '1 day') returning id`)).id;
});

test('an executive accepts or rejects their own applicants; nothing final happens', async () => {
  const a = await app([md]); const b = await app([md]);
  await decide(mdExec, a, 'accept', md);
  await decide(mdExec, b, 'reject');
  assert.deepEqual(await row(a), { stage: 'interview', decision: 'accept', decision_team_id: md, rejection_notified_at: null });
  assert.equal((await row(b)).stage, 'interview');
  await rejects(decide(coachExec, a, 'reject'), /not_allowed/);
  await rejects(decide(mdExec, a, 'accept', coach), /not_allowed/);
});

test('reallocation: everyone on the board sees it, and any executive can take them', async () => {
  const a = await app([md]);
  await rejects(decide(mdExec, a, 'reallocate'), /pick_a_team/);
  await decide(mdExec, a, 'reallocate', cc, 'Great writer');
  for (const who of [coachExec, ccExec, chair]) {
    const list = await db.as(who, async ({ one }) => (await one('select reallocation_list() l')).l);
    assert.ok(list.some((x) => x.id === a && x.decision_note === 'Great writer' && x.applicant_email));
  }
  await decide(coachExec, a, 'accept', coach);
  assert.deepEqual([(await row(a)).decision, (await row(a)).decision_team_id], ['accept', coach]);
  assert.equal((await db.as(coachExec, ({ q }) => q('select id from applications where id=$1', [a]))).length, 1);
  const assoc = await db.member('associate', 'media_design');
  await rejects(db.as(assoc, ({ q }) => q('select reallocation_list()')), /not_allowed/);
});

test('rejection emails: Chairman and Curators only, once, for rejected and leftover reallocated people', async () => {
  const a = await app([md]); const b = await app([cc]); const c = await app([coach]);
  await decide(mdExec, a, 'reject'); await decide(ccExec, b, 'reallocate', md); await decide(coachExec, c, 'reject');
  const send = (who, ids) => db.as(who, async ({ one }) => (await one('select reject_for_email($1) r', [ids])).r);
  await rejects(send(mdExec, [a]), /not_allowed/);
  const mkt = await send(mktCurator, [a, b, c]);
  assert.equal(mkt.length, 2);
  assert.equal((await row(c)).stage, 'interview');
  assert.equal((await send(chair, [a, b, c])).length, 1);
  assert.equal((await send(chair, [a, b, c])).length, 0);
  const r = await row(b);
  assert.equal(r.stage, 'rejected'); assert.ok(r.rejection_notified_at);
  await rejects(decide(mdExec, a, 'accept', md), /application_closed/);
});

test('the Chairman can make a reallocated, accepted applicant a member of that team', async () => {
  const a = await app([md]);
  await decide(mdExec, a, 'reallocate', coach); await decide(coachExec, a, 'accept', coach);
  const r = await db.as(chair, async ({ one }) => (await one('select accept_application($1,$2) r', [a, coach])).r);
  assert.equal(r.stage, 'accepted');
});
