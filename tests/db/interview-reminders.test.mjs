import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, cycle, team, n = 0;
const claim = () => db.as('service', async ({ one }) => (await one('select claim_interview_reminders() r')).r);
const booked = async (inHours, bookedHoursAgo = 48) => {
  n++;
  const a = await db.one(`insert into applications(cycle_id,applicant_name,applicant_email,applicant_phone,team_choices,status_token_hash,consent_at,stage)
    values ($1,'Person ${n}','p${n}@gmail.com','+2010${String(n).padStart(8, '0')}',$2,'h${n}',now(),'interview') returning id`, [cycle.id, [team]]);
  return (await db.one(`insert into interview_slots(cycle_id,team_id,starts_at,ends_at,location,application_id,booked_at)
    values ($1,$2,now()+make_interval(mins => $3::int),now()+make_interval(mins => $3::int + 20),'A6 3rd Floor',$4,now()-make_interval(hours => $5::int)) returning id`,
    [cycle.id, team, Math.round(inHours * 60), a.id, bookedHoursAgo])).id;
};
before(async () => {
  db = await createDb(); await db.member('chairman'); team = await db.team('media_design');
  cycle = await db.one(`insert into recruitment_cycles(name,opens_at,closes_at) values ('R',now()-interval '3 day',now()+interval '1 day') returning id`);
});

test('reminds once, only within 12 hours, and not people who just booked', async () => {
  const soon = await booked(11.9); await booked(12.5); await booked(5, 1); await booked(-1);
  const first = await claim();
  assert.deepEqual(first.map((r) => r.slot_id), [soon]);
  assert.equal(first[0].place_changed, false);
  assert.equal((await claim()).length, 0);
  await db.as('service', ({ q }) => q('select release_interview_reminder($1)', [soon]));
  assert.equal((await claim()).length, 1);
});

test('a new place is told to everyone due, again if already reminded; respelling it is not a change', async () => {
  await db.q(`update interview_slots set location = 'a6, 3rd floor'`);
  assert.equal((await claim()).length, 0);
  await db.q(`update interview_slots set location = 'A2 ground floor, beside hall 21'`);
  const out = await claim();
  assert.equal(out.length, 2);
  assert.ok(out.every((r) => r.place_changed && r.location.startsWith('A2')));
});

test('rejected applicants are not reminded and nobody else can run it', async () => {
  const s = await booked(6);
  await db.q(`update applications set stage='rejected' where id=(select application_id from interview_slots where id=$1)`, [s]);
  assert.equal((await claim()).length, 0);
  await rejects(db.as('anon', ({ q }) => q('select claim_interview_reminders()')), /permission denied/);
});
