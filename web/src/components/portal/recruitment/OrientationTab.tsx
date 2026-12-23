'use client';
// Orientation before a round: the Chairman sets the days, the board sees
// who signed up for their teams and ticks who came.
import { Copy, Plus, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Modal, Select, Skeleton, TextArea, TextInput } from '@/components/ui';
import { Paged } from '@/components/Paged';
import { api } from '@/lib/api';
import { orientationApi, type OrientationDay, type OrientationSignup } from '@/lib/api/orientation';
import { recruitmentApi } from '@/lib/api/phase2b';
import { BASE_PATH } from '@/lib/env';
import { downloadXlsx } from '@/lib/xlsx';
import { fmtDate, fmtTime, fromLocalInput } from '@/lib/format';
import type { Cycle, Team } from '@/lib/types';

export function OrientationTab() {
  const { me } = usePortal();
  const toast = useToast();
  const chair = me.role === 'chairman';
  const [cycles, setCycles] = useState<Cycle[] | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [cycleId, setCycleId] = useState('');
  const [days, setDays] = useState<OrientationDay[] | null>(null);
  const [rows, setRows] = useState<OrientationSignup[]>([]);
  const [adding, setAdding] = useState(false);
  const [reminding, setReminding] = useState<OrientationDay | null>(null);
  const [dayFilter, setDayFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    Promise.all([recruitmentApi.listCycles(), api.listTeams()]).then(([c, t]) => {
      const assoc = c.filter((x) => x.kind === 'associates');
      setCycles(assoc); setTeams(t);
      // Default: the round still being planned, else the newest.
      setCycleId((assoc.filter((x) => Date.parse(x.closes_at) > Date.now()).sort((a, b) => a.opens_at.localeCompare(b.opens_at))[0] ?? assoc[0])?.id ?? '');
    }).catch(() => setCycles([]));
  }, []);
  const load = useCallback(async () => {
    if (!cycleId) return;
    const [d, s] = await Promise.all([orientationApi.listDays(cycleId), orientationApi.listSignups(cycleId)]);
    setDays(d); setRows(s);
  }, [cycleId]);
  useEffect(() => { setDays(null); load().catch(() => setDays([])); }, [load]);

  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? '';
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rows.filter((r) => (!dayFilter || r.day_id === dayFilter) && (!teamFilter || r.team_ids.includes(teamFilter))
      && (!n || [r.name, r.guc_id, r.email, r.major ?? ''].some((v) => v.toLowerCase().includes(n))));
  }, [rows, dayFilter, teamFilter, q]);
  const byTeam = useMemo(() => teams.map((t) => ({ t, n: rows.filter((r) => r.team_ids.includes(t.id)).length })).filter((x) => x.n), [rows, teams]);

  if (cycles === null) return <Skeleton kind="table" />;
  if (!cycles.length) return <EmptyState title="No associates round yet.">{chair ? 'Create the round in “Rounds” first (its open date can be after orientation), then add the orientation days here.' : 'The Chairman sets up orientation with the next round.'}</EmptyState>;

  const removeDay = async (d: OrientationDay) => {
    if (!confirm(`Remove ${fmtDate(d.starts_at)} and everyone signed up for it?`)) return;
    try { await orientationApi.deleteDay(d.id); toast('ok', 'Day removed.'); load(); } catch (e) { toast('bad', 'That didn’t work.', (e as Error).message); }
  };
  const tick = async (r: OrientationSignup) => {
    setRows((x) => x.map((y) => y.id === r.id ? { ...y, attended: !r.attended } : y));
    try { await orientationApi.setAttended(r.id, !r.attended); } catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); load(); }
  };
  const copyLink = () => { navigator.clipboard?.writeText(`${location.origin}${BASE_PATH}/orientation/`); toast('ok', 'Sign-up link copied.'); };
  const exportCsv = async () => {
    const round = cycles.find((c) => c.id === cycleId)?.name ?? 'Orientation';
    const tidy = (n: string) => n.trim().replace(/\s+/g, ' ').replace(/\b\p{Ll}/gu, (c) => c.toUpperCase());
    const dayOf = (id: string) => days?.find((d) => d.id === id);
    try {
      await downloadXlsx(`TEDxGUC orientation sign-ups - ${round}`, {
        title: 'Orientation sign-ups',
        subtitle: `${round} · ${shown.length} student${shown.length === 1 ? '' : 's'} · exported ${fmtDate(new Date().toISOString(), { year: true })}`,
        sheetName: 'Sign-ups',
        columns: [{ header: '#', width: 6 }, { header: 'Name', width: 28 }, { header: 'GUC ID', width: 12 }, { header: 'Email', width: 38 }, { header: 'Major', width: 26 }, { header: 'Day', width: 22 }, { header: 'Interested in', width: 44 }, { header: 'Came', width: 9 }],
        rows: shown.map((r, i) => {
          const d = dayOf(r.day_id);
          return [i + 1, tidy(r.name), r.guc_id, r.email, r.major ?? '', d ? `${fmtDate(d.starts_at)} · ${fmtTime(d.starts_at)}` : '', r.team_ids.map(teamName).join(', '), r.attended ? 'Yes' : 'No'];
        }),
      });
    } catch (e) { toast('bad', 'Download failed.', (e as Error).message); }
  };

  return (
    <div className="grid gap-s5">
      <div className="flex flex-wrap items-end gap-s3">
        <div className="min-w-[240px]"><Select label="Round" value={cycleId} onChange={(e) => setCycleId(e.target.value)}>{cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
        <Button variant="secondary" onClick={copyLink}><Copy size={16} aria-hidden="true" />Copy sign-up link</Button>
      </div>
      <p className="text-caption text-ink-3 -mt-s3">The orientation page is not an event: it doesn’t show with the events. Share the link, or students find it from the Join page while orientation is coming up. Students sign up with their GUC ID and any email.</p>

      {reminding && <ReminderDialog day={reminding} count={rows.filter((r) => r.day_id === reminding.id).length} onClose={() => setReminding(null)} onSent={() => { setReminding(null); load(); }} />}
      <section className="grid gap-s3">
        <h2 className="h4 uppercase">Days</h2>
        {days === null ? <Skeleton kind="rows" n={2} /> : days.length === 0 ? <p className="text-ink-2">No days yet.{chair ? ' Orientation usually runs on two days; add both.' : ''}</p> : (
          <ul className="grid gap-s2 sm:grid-cols-2">
            {days.map((d) => {
              const n = rows.filter((r) => r.day_id === d.id).length;
              return (
                <li key={d.id} className="tx-card grid grid-cols-[minmax(0,1fr)_auto] gap-s3 items-center" style={{ padding: '12px 16px' }}>
                  <span className="grid min-w-0"><span className="font-semibold">{fmtDate(d.starts_at)} · {fmtTime(d.starts_at)}–{fmtTime(d.ends_at)}</span>
                    <span className="text-caption text-ink-3 truncate">{d.location ?? 'No place yet'} · {n}{d.capacity ? ` / ${d.capacity}` : ''} signed up{chair || me.role === 'curator' ? '' : ' (your teams)'}</span></span>
                  <span className="flex items-center gap-s1">
                    {(chair || me.role === 'curator') && n > 0 && <Button small variant="secondary" onClick={() => setReminding(d)}><Send size={16} aria-hidden="true" />Send reminder</Button>}
                    {chair && <button className="tx-iconbtn" aria-label={`Remove ${fmtDate(d.starts_at)}`} onClick={() => removeDay(d)}><Trash2 size={18} /></button>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {chair && <Button className="justify-self-start" variant="secondary" onClick={() => setAdding(true)}><Plus aria-hidden="true" />Add a day</Button>}
      </section>

      <section className="grid gap-s3">
        <div className="flex flex-wrap items-end justify-between gap-s3">
          <h2 className="h4 uppercase">Signed up · {shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`}</h2>
          {!!shown.length && <Button variant="secondary" small onClick={exportCsv}>Download Excel</Button>}
        </div>
        <div className="flex flex-wrap items-end gap-s3">
          <div className="min-w-[200px] flex-1 max-w-[320px]"><TextInput label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, GUC ID, email, major" /></div>
          {days && days.length > 1 && <div className="min-w-[180px]"><Select label="Day" value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}><option value="">All days</option>{days.map((d) => <option key={d.id} value={d.id}>{fmtDate(d.starts_at)} · {rows.filter((r) => r.day_id === d.id).length}</option>)}</Select></div>}
          {byTeam.length > 0 && <div className="min-w-[200px]"><Select label="Team" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}><option value="">All teams</option>{byTeam.map(({ t, n }) => <option key={t.id} value={t.id}>{t.name} · {n}</option>)}</Select></div>}
        </div>
        {!!byTeam.length && <div className="flex flex-wrap gap-s2">{byTeam.map(({ t, n }) => <button key={t.id} type="button" className="bg-transparent border-0 p-0 cursor-pointer" onClick={() => setTeamFilter(teamFilter === t.id ? '' : t.id)} aria-pressed={teamFilter === t.id}><Chip kind={teamFilter === t.id ? 'ok' : 'soft'}>{t.name} · {n}</Chip></button>)}</div>}
        {!shown.length ? <p className="text-ink-2">{rows.length ? 'No one matches.' : 'Nobody yet.'}</p> : (
          <Paged list={shown} resetKey={`${cycleId}|${q}|${dayFilter}|${teamFilter}`}>{(items) => <div className="overflow-x-auto">
            <table className="tx-table w-full">
              <thead><tr><th>Name</th><th>GUC ID</th><th>Email</th><th>Major</th><th>Day</th><th>Interested in</th><th>Came</th></tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r.id}>
                  <td className="font-semibold">{r.name}</td><td>{r.guc_id}</td><td className="text-body-sm">{r.email}</td><td className="text-body-sm">{r.major ?? '—'}</td>
                  <td>{fmtDate(days?.find((d) => d.id === r.day_id)?.starts_at ?? '')}</td>
                  <td className="text-body-sm">{r.team_ids.map(teamName).join(', ')}</td>
                  <td><input type="checkbox" checked={r.attended} onChange={() => tick(r)} aria-label={`${r.name} came`} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>}</Paged>
        )}
      </section>
      {adding && <DayModal cycleId={cycleId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function DayModal({ cycleId, onClose, onSaved }: { cycleId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [date, setDate] = useState('');
  const [from, setFrom] = useState('12:00');
  const [to, setTo] = useState('15:00');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!date || !from || !to || to <= from) { toast('bad', 'Pick a date, and an end time after the start.'); return; }
    setBusy(true);
    try {
      await orientationApi.saveDay({ cycle_id: cycleId, starts_at: fromLocalInput(`${date}T${from}`), ends_at: fromLocalInput(`${date}T${to}`), location: location.trim() || null, capacity: capacity ? Math.max(1, parseInt(capacity, 10)) : null });
      toast('ok', 'Day added.'); onSaved();
    } catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add an orientation day" actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Add day</Button></>}>
      <div className="grid gap-s4">
        <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="grid gap-s4 grid-cols-2">
          <TextInput label="From" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextInput label="To" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <TextInput label="Place" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Building C, Hall C7.01" />
        <TextInput label="Seats (optional)" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} help="Leave empty for no limit." />
      </div>
    </Modal>
  );
}

// "We're waiting for you": asks where it is, then emails everyone signed up for that day.
function ReminderDialog({ day, count, onClose, onSent }: { day: OrientationDay; count: number; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [location, setLocation] = useState(day.location ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!location.trim()) { toast('bad', 'Add the location.'); return; }
    setBusy(true);
    try {
      const r = await orientationApi.sendReminder(day.id, location.trim(), note.trim());
      toast('ok', `Reminder sent to ${r.sent} of ${r.total}.`, r.sent < r.total ? 'Some emails didn’t go out; try again later for them.' : undefined);
      onSent();
    } catch (e) { toast('bad', 'Reminder not sent.', (e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Modal open title="Send a reminder" onClose={() => { if (!busy) onClose(); }}
      actions={<><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button loading={busy} onClick={send}><Send size={16} aria-hidden="true" />Send to {count}</Button></>}>
      <div className="grid gap-s4">
        <p className="text-body-sm text-ink-2">Everyone signed up for <b>{fmtDate(day.starts_at)} · {fmtTime(day.starts_at)}–{fmtTime(day.ends_at)}</b> gets the same email in Bcc (they can’t see each other). You get it as the To, as your copy.</p>
        <TextInput label="Where is it?" value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Hall H19, Building B" help="Saved on the day too." />
        <TextArea label="Anything else? (optional)" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Use gate 3. Bring your GUC ID." />
        <div aria-label="Email preview" style={{ background: '#fff', color: '#171717', borderRadius: 12, overflow: 'hidden', border: '1px solid #dedbd8' }}>
          <div style={{ padding: '14px 18px', borderTop: '6px solid #eb0028', borderBottom: '1px solid #eee' }}>
            <p style={{ fontSize: 11, letterSpacing: '.12em', color: '#eb0028', fontWeight: 700 }}>TEDXGUC ORIENTATION DAY</p>
            <p style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>We&apos;re waiting for you!</p>
          </div>
          <div style={{ padding: '14px 18px', display: 'grid', gap: 10, fontSize: 14 }}>
            <p>Your TEDxGUC Orientation Day is coming up. Here is when and where.</p>
            {note.trim() && <p style={{ whiteSpace: 'pre-line' }}>{note.trim()}</p>}
            <dl style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: '6px 12px' }}>
              <dt style={{ color: '#635f5c' }}>When</dt><dd style={{ fontWeight: 700 }}>{fmtDate(day.starts_at)}, {fmtTime(day.starts_at)}–{fmtTime(day.ends_at)}</dd>
              <dt style={{ color: '#635f5c' }}>Where</dt><dd style={{ fontWeight: 700 }}>{location.trim() || '…'}</dd>
            </dl>
          </div>
        </div>
      </div>
    </Modal>
  );
}
