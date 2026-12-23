'use client';
// Interview availability, Calendly style (FR-4.4). Board members say when
// they're free (a day, a from–to window, an interview length); the portal
// cuts it into slots and invited applicants book one from their link.
import { ChevronLeft, ChevronRight, Download, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, Modal, Select, Skeleton } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { cairoDay, fmtDate, fmtTime } from '@/lib/format';
import { downloadXlsx } from '@/lib/xlsx';
import { AvailabilitySettings } from './AvailabilitySettings';
import { TeamQuestions } from './TeamQuestions';
import { manageableTeams } from '@/lib/roles';
import type { Application, Cycle, InterviewSlot } from '@/lib/types';

const DAY = 86400_000;
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const addDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

export function InterviewsTab() {
  const { me, team, teams, memberName } = usePortal();
  const toast = useToast();
  const [slots, setSlots] = useState<InterviewSlot[] | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [weekStart, setWeekStart] = useState(() => cairoDay(new Date()));
  const [open, setOpen] = useState<InterviewSlot | null>(null);
  // The Chairman sees every team, a Curator their teams, an Executive their team.
  const [who, setWho] = useState<string>('all');
  const load = useCallback(() => {
    recruitmentApi.listSlots().then(setSlots).catch(() => setSlots([]));
    recruitmentApi.listApplications().then(setApps).catch(() => {});
    recruitmentApi.listCycles().then(setCycles).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const mine = manageableTeams(me, teams);
  const active = cycles.filter((c) => c.kind === 'associates' && new Date(c.closes_at).getTime() > Date.now() - 30 * DAY);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const mineIds = useMemo(() => new Set(mine.map((t) => t.id)), [mine]);
  const visible = useMemo(() => (slots ?? []).filter((s) => mineIds.has(s.team_id)), [slots, mineIds]);
  const shownTeams = mine.filter((t) => visible.some((s) => s.team_id === t.id));
  const shown = useMemo(() => visible.filter((s) => who === 'all' || s.team_id === who), [visible, who]);
  const byDay = useMemo(() => {
    const m: Record<string, InterviewSlot[]> = {};
    for (const s of shown) (m[cairoDay(s.starts_at)] ??= []).push(s);
    for (const k of Object.keys(m)) m[k].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    return m;
  }, [shown]);
  const booked = shown.filter((s) => s.application_id && new Date(s.ends_at).getTime() > Date.now()).length;
  const free = shown.filter((s) => !s.application_id && new Date(s.starts_at).getTime() > Date.now()).length;
  // Branded Excel of every upcoming interview for the team picked above, one tab per team.
  const download = async () => {
    const columns = [{ header: 'Day', width: 18 }, { header: 'Time', width: 16 }, { header: 'Team', width: 26 }, { header: 'Place', width: 30 }, { header: 'Applicant', width: 28 }, { header: 'GUC ID', width: 12 }, { header: 'Major', width: 24 }, { header: 'Email', width: 34 }, { header: 'Phone', width: 17 }, { header: '2nd choice', width: 24 }];
    const list = shown.filter((s) => s.application_id && new Date(s.ends_at).getTime() > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const rowOf = (s: InterviewSlot) => { const a = app(s); return [fmtDate(s.starts_at), `${fmtTime(s.starts_at)} – ${fmtTime(s.ends_at)}`, team(s.team_id)?.name ?? '', s.location ?? '', a?.applicant_name ?? '', a?.answers.guc_id ?? '', a?.answers.major ?? '', a?.applicant_email ?? '', a?.applicant_phone ?? '', a?.team_choices[1] ? team(a.team_choices[1])?.name ?? '' : '']; };
    const sub = (n: number) => `${n} interview${n === 1 ? '' : 's'} booked · exported ${fmtDate(new Date().toISOString(), { year: true })}`;
    const one = who === 'all' ? null : team(who)?.name ?? 'Team';
    const sheets = [{ title: one ? `${one} interviews` : 'Interview schedule', subtitle: sub(list.length), sheetName: one ?? 'All interviews', columns, rows: list.map(rowOf) }];
    if (!one) for (const t of mine) { const l = list.filter((s) => s.team_id === t.id); if (l.length) sheets.push({ title: `${t.name} interviews`, subtitle: sub(l.length), sheetName: t.name, columns, rows: l.map(rowOf) }); }
    try { await downloadXlsx(`TEDxGUC interviews - ${one ?? 'all teams'}`, sheets); } catch (e) { toast('bad', 'Download failed.', (e as Error).message); }
  };
  const app = (s: InterviewSlot) => apps.find((a) => a.id === s.application_id);

  const remove = async (s: InterviewSlot) => {
    try { await recruitmentApi.deleteSlot(s.id); setOpen(null); load(); } catch (e) { toast('bad', 'Couldn’t remove.', (e as Error).message); }
  };

  return (
    <div className="grid gap-s6">
      <TeamQuestions cycles={active} teamIds={mine.map((t) => t.id)} />
      <AvailabilitySettings cycles={active} teamIds={mine.map((t) => t.id)} onSaved={load} />

      <section className="grid gap-s3">
        {mine.length > 1 && (
          <div className="max-w-[320px]">
            <Select label="Team" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="all">All teams</option>
              {mine.map((t) => <option key={t.id} value={t.id}>{t.name}{shownTeams.some((x) => x.id === t.id) ? '' : ' (no times yet)'}</option>)}
            </Select>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-s3">
          <div className="flex flex-wrap gap-s2">
            <Chip kind="ok">{booked} booked</Chip>
            {booked > 0 && <Button small variant="secondary" onClick={download}><Download size={16} aria-hidden="true" />Download Excel</Button>}
            <Chip kind="soft">{free} free</Chip>
          </div>
          <div className="flex items-center gap-s1">
            <button type="button" className="tx-iconbtn" aria-label="Previous week" onClick={() => setWeekStart(addDays(weekStart, -7))}><ChevronLeft /></button>
            <span className="text-body-sm font-semibold whitespace-nowrap">{dayLabel(days[0])} – {dayLabel(days[6])}</span>
            <button type="button" className="tx-iconbtn" aria-label="Next week" onClick={() => setWeekStart(addDays(weekStart, 7))}><ChevronRight /></button>
          </div>
        </div>
        {slots === null ? <Skeleton kind="calendar" n={21} /> : (
          <div className="overflow-x-auto -mx-s4 px-s4 md:mx-0 md:px-0">
            <div className="grid grid-cols-7 gap-s2 min-w-[760px]">
              {days.map((d) => (
                <div key={d} className="grid gap-s1 content-start">
                  <div className={`tx-label text-center py-s1 border-b-2 ${d === cairoDay(new Date()) ? 'border-accent' : 'border-line'}`}>{dayLabel(d)}</div>
                  {(byDay[d] ?? []).length === 0 && <span className="caption tx-faint text-center py-s3">—</span>}
                  {(byDay[d] ?? []).map((s) => {
                    const a = app(s);
                    const past = new Date(s.ends_at).getTime() < Date.now();
                    return (
                      <button key={s.id} type="button" onClick={() => setOpen(s)}
                        className={`text-left px-s2 py-s1 text-caption border ${a ? 'bg-accent text-on-accent border-accent' : 'border-line-strong hover:bg-surface-2'} ${past ? 'opacity-50' : ''}`}>
                        <span className="font-semibold tx-num block">{fmtTime(s.starts_at)}</span>
                        <span className="block truncate">{a ? a.applicant_name : 'Free'}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${dayLabel(cairoDay(open.starts_at))} · ${fmtTime(open.starts_at)}–${fmtTime(open.ends_at)}` : ''}
        actions={open && !open.application_id ? <><Button variant="secondary" onClick={() => setOpen(null)}>Close</Button><Button variant="danger" onClick={() => remove(open)}><Trash2 size={16} aria-hidden="true" />Remove this time</Button></> : undefined}>
        {open && (() => {
          const a = app(open);
          return (
            <div className="grid gap-s3 text-body-sm">
              <p className="text-ink-2">{team(open.team_id)?.name}{open.location ? ` · ${open.location}` : ''} · with {open.interviewer_ids.map(memberName).join(', ') || 'someone'}</p>
              {a ? (
                <dl className="grid grid-cols-[100px_minmax(0,1fr)] gap-x-s3 gap-y-s1">
                  <dt className="tx-label pt-[2px]">Name</dt><dd className="font-semibold">{a.applicant_name}</dd>
                  {a.answers.guc_id && <><dt className="tx-label pt-[2px]">GUC ID</dt><dd>{a.answers.guc_id}</dd></>}
                  {a.answers.major && <><dt className="tx-label pt-[2px]">Major</dt><dd>{a.answers.major}</dd></>}
                  <dt className="tx-label pt-[2px]">Email</dt><dd className="[overflow-wrap:anywhere]">{a.applicant_email}</dd>
                  {a.applicant_phone && <><dt className="tx-label pt-[2px]">Phone</dt><dd>{a.applicant_phone}</dd></>}
                  <dt className="tx-label pt-[2px]">1st choice</dt><dd>{team(a.team_choices[0])?.name}</dd>
                  <dt className="tx-label pt-[2px]">2nd</dt><dd>{a.team_choices[1] ? team(a.team_choices[1])?.name : 'None'}</dd>
                </dl>
              ) : <p>No one has booked this time yet.</p>}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
