import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, rejects } from './harness.mjs';
let db, chair, ops, mkt, exec, id;
const save = (who, key, v) => db.as(who, ({ q }) => q('select save_report_section($1,$2,$3)', [id, key, v]));
before(async () => {
  db = await createDb(); chair = await db.member('chairman'); ops = await db.member('curator', 'operations'); mkt = await db.member('curator', 'marketing');
  exec = await db.member('executive', 'media_design');
  id = (await db.as(chair, ({ one }) => one(`insert into reports(title,period_from,period_to) values ('Winter 2027','2026-09-01','2027-01-31') returning id`))).id;
});

test('the Chairman creates; Curators edit their own sections only; executives see nothing', async () => {
  await rejects(db.as(ops, ({ q }) => q(`insert into reports(title,period_from,period_to) values ('X','2026-01-01','2026-02-01')`)), /row-level security|permission/);
  await save(chair, 'mission', { mission: 'M', vision: 'V' });
  await save(ops, 'partners', { note: 'deals' });
  await save(mkt, 'social', { views: 600000 });
  await rejects(save(mkt, 'partners', {}), /not_allowed/);
  await rejects(save(ops, 'mission', {}), /not_allowed/);
  await save(mkt, 'team_marketing', { highlights: 'Campaign' });
  await rejects(save(mkt, 'team_talks', {}), /not_allowed/);
  await rejects(save(exec, 'social', {}), /not_allowed/);
  const r = await db.one('select content from reports where id=$1', [id]);
  assert.equal(r.content.social.views, 600000); assert.equal(r.content.mission.vision, 'V');
  assert.equal((await db.as(exec, ({ q }) => q('select id from reports'))).length, 0);
  assert.equal((await db.as(ops, ({ q }) => q('select id from reports'))).length, 1);
});

test('numbers for a period come from the portal', async () => {
  await db.q(`insert into meetings(type,title,starts_at) values ('board_meeting','Board',now()),('general_assembly','GA',now())`);
  const s = await db.as(chair, async ({ one }) => (await one(`select report_stats(current_date - 1, current_date + 1) s`)).s);
  assert.equal(s.meetings.board, 1); assert.equal(s.meetings.general, 1); assert.equal(s.meetings.total, 2);
  assert.ok(Array.isArray(s.events) && Array.isArray(s.board) && s.board.length > 0);
  assert.ok(s.teams.length >= 8 && s.teams.every((t) => 'tasks_done' in t && 'attendance' in t && 'accepted' in t));
  await rejects(db.as(exec, ({ q }) => q('select report_stats(current_date, current_date)')), /not_allowed/);
});
