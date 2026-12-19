import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, cycle, md, cc, chair, mdExec, assoc, slot;
const add = (who, email, phone, teams, slotId = null) => db.as(who, async ({ one }) => (await one('select add_applicant($1,$2,$3,$4,$5,$6,$7,$8) id', [cycle, 'Walk In', email, phone, '58-1111', 'Engineering', teams, slotId])).id);
before(async () => {
  db = await createDb(); chair = await db.member('chairman'); md = await db.team('media_design'); cc = await db.team('campaigns_copyrights');
  mdExec = await db.member('executive', 'media_design'); assoc = await db.member('associate', 'media_design');
  cycle = (await db.one(`insert into recruitment_cycles(name,opens_at,closes_at) values ('R',now()-interval '9 day',now()-interval '1 day') returning id`)).id;
  slot = (await db.one(`insert into interview_slots(cycle_id,team_id,starts_at,ends_at) values ($1,$2,now()+interval '1 day',now()+interval '1 day 20 minute') returning id`, [cycle, md])).id;
});

test('an executive adds a walk-in to their own team, even after the form closed, and books a time', async () => {
  const id = await add(mdExec, 'walk@student.guc.edu.eg', '01011112222', [md, cc], slot);
  const a = await db.one('select stage, answers from applications where id=$1', [id]);
  assert.equal(a.stage, 'interview'); assert.equal(a.answers.guc_id, '58-1111');
  assert.equal((await db.one('select application_id from interview_slots where id=$1', [slot])).application_id, id);
});

test('rules still apply: own team only, no associates, one application per email or phone, free times only', async () => {
  await rejects(add(mdExec, 'x1@gmail.com', '01011113333', [cc]), /not_allowed/);
  await rejects(add(assoc, 'x2@gmail.com', '01011114444', [md]), /not_allowed/);
  await rejects(add(chair, 'walk@student.guc.edu.eg', '01099999999', [md]), /already_applied/);
  await rejects(add(chair, 'x3@gmail.com', '01011112222', [md]), /already_applied/);
  await rejects(add(chair, 'x4@gmail.com', '01011115555', [md], slot), /slot_taken/);
  assert.ok(await add(chair, 'x5@gmail.com', '01011116666', [cc]));
});
