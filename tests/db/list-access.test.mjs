import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, people, teams;
before(async () => {
  db = await createDb();
  teams = (await db.q(`select t.id, t.kind from teams t join seasons s on s.id = t.season_id and s.is_active`));
  const chair = await db.member('chairman');
  people = { chair, mkt: await db.member('curator', 'marketing'), talks: await db.member('curator', 'talks'), ops: await db.member('curator', 'operations'),
    md: await db.member('executive', 'media_design'), coach: await db.member('executive', 'coaching'), assoc: await db.member('associate', 'media_design') };
  const cycle = (await db.one(`insert into recruitment_cycles(name,opens_at,closes_at) values ('R',now()-interval '1 day',now()+interval '9 day') returning id`)).id;
  const day = (await db.one(`insert into orientation_days(cycle_id,starts_at,ends_at) values ($1,now()+interval '3 day',now()+interval '3 day 3 hour') returning id`, [cycle])).id;
  let n = 0;
  for (const a of teams) for (const b of [null, ...teams.slice(0, 4)]) {
    if (b?.id === a.id) continue; n++;
    const choices = b ? [a.id, b.id] : [a.id];
    const other = teams[(n * 3) % teams.length].id;
    const id = (await db.one(`insert into applications(cycle_id,applicant_name,applicant_email,applicant_phone,team_choices,status_token_hash,consent_at,decision,decision_team_id)
      values ($1,'P${n}','p${n}@gmail.com','+2010${String(n).padStart(8, '0')}',$2,'h${n}',now(),$3,$4) returning id`, [cycle, choices, n % 3 === 0 ? 'reallocate' : null, n % 3 === 0 ? other : null])).id;
    if (n % 4 === 0 && other !== a.id) await db.q(`insert into application_referrals(application_id,from_team_id,to_team_id,referred_by) values ($1,$2,$3,$4)`, [id, a.id, other, chair]);
    await db.q(`insert into interview_slots(cycle_id,team_id,starts_at,ends_at) values ($1,$2,now()+make_interval(hours => $3::int),now()+make_interval(hours => $3::int, mins => 20))`, [cycle, a.id, n + 5]);
    await db.q(`insert into orientation_signups(cycle_id,day_id,name,guc_id,email,team_ids) values ($1,$2,'S${n}','58-${10000 + n}','s${n}@gmail.com',$3)`, [cycle, day, choices]);
  }
});
const ids = async (who, table) => (await db.as(who, ({ q }) => q(`select id from ${table} order by id`))).map((r) => r.id);
const expected = async (sql, uid) => (await db.q(sql, [uid])).map((r) => r.id);

test('every role sees exactly the applications, times and sign-ups the original per-row rules allow', async () => {
  const seen = {};
  for (const [name, uid] of Object.entries(people)) {
    const apps = await ids(uid, 'applications');
    assert.deepEqual(apps, await expected(`select id from applications where private.can_review_application_id(id,$1) order by id`, uid), `${name} applications`);
    assert.deepEqual(await ids(uid, 'interview_slots'), await expected(`select id from interview_slots where private.can_manage_team(team_id,$1) order by id`, uid), `${name} times`);
    assert.deepEqual(await ids(uid, 'orientation_signups'), await expected(`select id from orientation_signups where private.is_chairman($1) or private.can_review_application(team_ids,$1) or private.my_role($1) = 'curator' order by id`, uid), `${name} sign-ups`);
    seen[name] = apps.length;
  }
  // The comparison would be worthless if everybody saw all or nothing.
  assert.equal(seen.assoc, 0); assert.ok(seen.md > 0 && seen.md < seen.mkt && seen.mkt < seen.chair, JSON.stringify(seen));
});

test('guests see nothing and executives still cannot change another team’s times', async () => {
  for (const t of ['applications', 'interview_slots', 'orientation_signups']) await rejects(db.as('anon', ({ q }) => q(`select id from ${t}`)), /permission denied/);
  const coach = teams.find((t) => t.kind === 'coaching').id; const md = teams.find((t) => t.kind === 'media_design').id;
  const upd = (team) => db.as(people.md, ({ q }) => q(`update interview_slots set location='X' where team_id=$1 returning id`, [team]));
  assert.equal((await upd(coach)).length, 0); assert.ok((await upd(md)).length > 0);
});
