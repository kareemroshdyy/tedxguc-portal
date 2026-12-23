'use client';
// Semester reports. The Chairman creates a report for a period; the portal fills
// in what it knows; the Chairman and each Curator write their sections; the
// result is a slide deck in the club's design, downloadable as a PDF.
import { ArrowLeft, Download, FileBarChart2, ImagePlus, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageTitle } from '@/components/Brand';
import { usePortal } from '@/components/portal/PortalContext';
import { DIVISIONS, ReportSlides, type C } from '@/components/portal/reports/Slides';
import { useToast } from '@/components/Toast';
import { Button, EmptyState, Modal, Skeleton, TextArea, TextInput } from '@/components/ui';
import { adminApi } from '@/lib/api/admin';
import { reportsApi, type ReportRow, type ReportStats } from '@/lib/api/reports';
import { fmtDate } from '@/lib/format';

type Field = { k: string; label: string; type: 'text' | 'textarea' | 'lines' | 'number' | 'photo' | 'photos'; max?: number; help?: string };
type Section = { key: string; label: string; owner: string | null; fields?: Field[]; list?: { label: string; fields: Field[] }; help?: string };

const SECTIONS: Section[] = [
  { key: 'cover', label: 'Cover', owner: null, fields: [{ k: 'badge', label: 'Big red word (optional)', type: 'text', help: 'For example AWG' }, { k: 'title', label: 'Title', type: 'text', help: 'Semester Report' }, { k: 'season', label: 'Season', type: 'text', help: 'For the Winter 2026 season' }] },
  { key: 'mission', label: 'Mission & Vision', owner: null, fields: [{ k: 'mission', label: 'Mission', type: 'textarea' }, { k: 'vision', label: 'Vision', type: 'textarea' }, { k: 'photos', label: 'Photos', type: 'photos', max: 2 }] },
  { key: 'phases', label: 'Phases & governance', owner: 'org_development', help: 'One slide per phase. Meeting counts from the portal are shown above to copy.', list: { label: 'Phase', fields: [
    { k: 'title', label: 'Title', type: 'text', help: 'Phase 1' }, { k: 'heading', label: 'Heading', type: 'text', help: 'Loose Ends: Preparation & Execution' }, { k: 'summary', label: 'Summary', type: 'textarea' },
    { k: 'focus', label: 'What the work centered on (one per line)', type: 'lines' }, { k: 'activities', label: 'Events & activities (one per line)', type: 'lines' },
    { k: 'governance', label: 'Governance & meetings (one per line)', type: 'lines' }, { k: 'photos', label: 'Photos', type: 'photos', max: 2 }] } },
  ...DIVISIONS.map(([kind, label]): Section => ({ key: `team_${kind}`, label: `${label} teams`, owner: kind, help: 'Numbers come from the portal. Write what each team worked on, one point per line.' })),
  { key: 'events', label: 'Events', owner: 'operations', help: 'One slide per event. Use the button to bring in this semester’s events from the portal, then add the rest.', list: { label: 'Event', fields: [
    { k: 'title', label: 'Event', type: 'text' }, { k: 'date', label: 'Date', type: 'text' }, { k: 'venue', label: 'Venue', type: 'text' },
    { k: 'attendees', label: 'Attendees', type: 'number' }, { k: 'spent', label: 'Money spent (EGP)', type: 'number' }, { k: 'speakers', label: 'Speakers', type: 'number' },
    { k: 'activations', label: 'Activations (one per line)', type: 'lines' }, { k: 'sponsors', label: 'Sponsors (one per line)', type: 'lines' }, { k: 'notes', label: 'About the event', type: 'textarea' }, { k: 'photo', label: 'Photo', type: 'photo' }] } },
  { key: 'achievements', label: 'Achievements', owner: null, fields: [{ k: 'items', label: 'Key achievements (one per line, up to 6)', type: 'lines' }, { k: 'photo', label: 'Photo or screenshot', type: 'photo' }] },
  { key: 'social', label: 'Social media', owner: 'marketing', list: { label: 'Platform', fields: [{ k: 'name', label: 'Platform', type: 'text', help: 'Instagram' }, { k: 'views', label: 'Views', type: 'number' }, { k: 'followers', label: 'Followers', type: 'number' }, { k: 'new_followers', label: 'New followers', type: 'number' }, { k: 'last_views', label: 'Views last year (for comparison)', type: 'number' }] }, fields: [{ k: 'notes', label: 'Notes', type: 'textarea' }, { k: 'photo', label: 'Dashboard screenshot', type: 'photo' }] },
  { key: 'media', label: 'Media & footage', owner: 'marketing', fields: [{ k: 'caption', label: 'Caption', type: 'text', help: 'Event highlights' }, { k: 'photos', label: 'Photos (up to 8)', type: 'photos', max: 8 }] },
  { key: 'website', label: 'Website', owner: null, fields: [{ k: 'text', label: 'Points (one per line)', type: 'lines' }, { k: 'photo', label: 'Screenshot', type: 'photo' }] },
  { key: 'partners', label: 'Partners', owner: 'operations', help: 'Use the button to bring in approved sponsor deals from Finance.', list: { label: 'Sponsor', fields: [{ k: 'name', label: 'Sponsor', type: 'text' }, { k: 'amount', label: 'Amount (EGP, optional)', type: 'number' }] },
    fields: [{ k: 'heading', label: 'Heading', type: 'text', help: 'Main event sponsors 2026' }, { k: 'event_cost', label: 'Main event cost (EGP)', type: 'number' }, { k: 'last_cost', label: 'Last year’s cost (EGP)', type: 'number' }, { k: 'note', label: 'Note', type: 'textarea' }] },
  { key: 'xaccess', label: 'X Access', owner: 'operations', fields: [{ k: 'text', label: 'Text (leave empty for the standard one)', type: 'textarea' }, { k: 'count', label: 'Sponsor count to show', type: 'text', help: 'Leave empty to use the portal count' }] },
  { key: 'milestones', label: 'Milestones', owner: null, list: { label: 'Milestone', fields: [{ k: 'title', label: 'Title', type: 'text' }, { k: 'text', label: 'Text', type: 'textarea' }, { k: 'photo', label: 'Photo', type: 'photo' }] } },
];

export default function ReportsPage() { return <Suspense fallback={<Skeleton kind="cards" n={2} />}><Reports /></Suspense>; }

function Reports() {
  const { me } = usePortal();
  const params = useSearchParams(); const router = useRouter();
  const id = params.get('id'); const print = params.get('print') === '1';
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const load = useCallback(() => reportsApi.list().then(setRows).catch(() => setRows([])), []);
  useEffect(() => { void load(); }, [load]);
  if (!['chairman', 'curator'].includes(me.role ?? '')) return <EmptyState title="Reports are for the Chairman and Curators">Ask the Chairman for the semester report.</EmptyState>;
  if (!rows) return <Skeleton kind="cards" n={2} />;
  const report = rows.find((r) => r.id === id);
  if (id && report) return <Editor report={report} print={print} onChanged={load} onBack={() => router.push('/portal/reports')} />;
  return <ReportList rows={rows} onOpen={(r) => router.push(`/portal/reports?id=${r}`)} onChanged={load} />;
}

function ReportList({ rows, onOpen, onChanged }: { rows: ReportRow[]; onOpen: (id: string) => void; onChanged: () => void }) {
  const { me } = usePortal(); const toast = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', from: '', to: '' });
  const create = async () => {
    try { const id = await reportsApi.create(f.title.trim(), f.from, f.to); setOpen(false); onChanged(); onOpen(id); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); }
  };
  return <>
    <PageTitle label="Reports" title="Semester reports" />
    {me.role === 'chairman' && <div className="mb-s5"><Button onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" />New report</Button></div>}
    {!rows.length ? <EmptyState title="No reports yet">{me.role === 'chairman' ? 'Create the semester report and pick its dates. The portal fills in what it knows.' : 'The Chairman creates the semester report; you can then fill in your division’s sections.'}</EmptyState> : (
      <ul className="grid gap-s3 sm:grid-cols-2 max-w-[900px]">{rows.map((r) => (
        <li key={r.id}><button type="button" className="tx-card w-full text-left grid gap-s1 cursor-pointer border-0 text-ink" onClick={() => onOpen(r.id)}>
          <FileBarChart2 className="text-accent" aria-hidden="true" /><b className="h4">{r.title}</b>
          <span className="text-body-sm text-ink-2">{fmtDate(r.period_from)} – {fmtDate(r.period_to)}</span>
          <span className="text-caption text-ink-3">{Object.keys(r.content ?? {}).length} sections filled · updated {fmtDate(r.updated_at)}</span>
        </button></li>))}
      </ul>)}
    <Modal open={open} onClose={() => setOpen(false)} title="New report" actions={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!f.title.trim() || !f.from || !f.to || f.to < f.from} onClick={create}>Create</Button></>}>
      <div className="grid gap-s3">
        <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Winter 2026 Semester Report" />
        <div className="grid grid-cols-2 gap-s3"><TextInput label="From" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><TextInput label="To" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
        <p className="text-caption text-ink-3">Meetings, events, recruitment and spending in these dates are counted automatically.</p>
      </div>
    </Modal>
  </>;
}

function Editor({ report, print, onChanged, onBack }: { report: ReportRow; print: boolean; onChanged: () => void; onBack: () => void }) {
  const { me } = usePortal(); const toast = useToast();
  const [stats, setStats] = useState<ReportStats | null>(null);
  const [content, setContent] = useState<C>(report.content as C);
  const [active, setActive] = useState('cover');
  const [dirty, setDirty] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const period = `${fmtDate(report.period_from, { year: true })} – ${fmtDate(report.period_to, { year: true })}`;
  useEffect(() => { reportsApi.stats(report.period_from, report.period_to).then(setStats).catch((e) => toast('bad', 'Numbers didn’t load.', (e as Error).message)); }, [report.period_from, report.period_to, toast]);
  useEffect(() => { if (print && stats) { const t = setTimeout(() => window.print(), 1500); return () => clearTimeout(t); } }, [print, stats]);
  const canEdit = (s: Section) => me.role === 'chairman' || (me.role === 'curator' && s.owner === me.division_kind);
  const sec = SECTIONS.find((s) => s.key === active)!;
  const value: C = content[active] ?? {};
  const set = (v: C) => { setContent((c) => ({ ...c, [active]: v })); setDirty(active); };

  const save = async () => {
    setBusy(true);
    try { await reportsApi.saveSection(report.id, active, content[active] ?? {}); setDirty(null); toast('ok', `${sec.label} saved.`); onChanged(); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm(`Delete “${report.title}”? This can’t be undone.`)) return;
    try { await reportsApi.remove(report.id); onChanged(); onBack(); } catch (e) { toast('bad', 'Couldn’t delete.', (e as Error).message); }
  };
  const importEvents = () => stats && set({ ...value, items: [...(value.items ?? []), ...stats.events.filter((e) => !(value.items ?? []).some((x: C) => x.title === e.title)).map((e) => ({
    title: e.title, date: fmtDate(e.date, { year: true }), venue: e.venue ?? '', attendees: e.checked_in || e.registered, spent: e.spent, speakers: e.speakers }))] });
  const importSponsors = () => stats && set({ ...value, items: [...(value.items ?? []), ...stats.sponsorships.filter((x) => !(value.items ?? []).some((y: C) => y.name === x.name)).map((x) => ({ name: x.name, amount: x.amount }))] });

  // The PDF: only the slides, one per page (the browser's Save as PDF).
  if (print) return createPortal(<div className="rs-print">{stats ? <ReportSlides title={report.title} period={period} c={content} s={stats} /> : <p className="rs-print__wait">Preparing the report…</p>}</div>, document.body);

  return (
    <div className="rp">
      <div className="rp-top">
        <button type="button" className="rp-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Reports</button>
        <h1>{report.title}<small>{period}</small></h1>
        <div className="rp-actions">
          <Button small variant="secondary" onClick={() => reportsApi.stats(report.period_from, report.period_to).then(setStats)}><RefreshCw size={15} aria-hidden="true" />Refresh numbers</Button>
          <a className="tx-btn tx-btn--small" href={`?id=${report.id}&print=1`} target="_blank" rel="noopener noreferrer"><Download size={15} aria-hidden="true" />Download PDF</a>
          {me.role === 'chairman' && <Button small variant="ghost" onClick={remove}><Trash2 size={15} aria-hidden="true" />Delete</Button>}
        </div>
      </div>
      <div className="rp-body">
        <nav className="rp-nav" aria-label="Sections">{SECTIONS.map((s) => (
          <button key={s.key} type="button" className={active === s.key ? 'is-on' : ''} onClick={() => { if (dirty && !confirm('You have unsaved changes in this section. Leave without saving?')) return; setDirty(null); setContent((c) => ({ ...c, ...(dirty ? { [dirty]: report.content[dirty] } : {}) })); setActive(s.key); }}>
            <span>{s.label}</span>{content[s.key] ? <i className="rp-dot" title="Filled" /> : null}{!canEdit(s) && <small>view</small>}
          </button>))}
        </nav>
        <div className="rp-form">
          <h2>{sec.label}</h2>
          {sec.help && <p className="rp-help">{sec.help}</p>}
          {!canEdit(sec) && <p className="rp-help">Only the Chairman{sec.owner ? ' and this division’s Curator' : ''} can edit this section.</p>}
          {active === 'phases' && stats && <p className="rp-stat">This period: Board {stats.meetings.board} · Division {stats.meetings.division} · Team {stats.meetings.team} · General {stats.meetings.general} · Workshops {stats.meetings.workshops} · {stats.meetings.total} meetings in total</p>}
          {active === 'events' && <Button small variant="secondary" disabled={!stats || !canEdit(sec)} onClick={importEvents}><Plus size={15} aria-hidden="true" />Add events from the portal ({stats?.events.length ?? 0})</Button>}
          {active === 'partners' && <Button small variant="secondary" disabled={!stats || !canEdit(sec)} onClick={importSponsors}><Plus size={15} aria-hidden="true" />Add approved sponsor deals ({stats?.sponsorships.length ?? 0})</Button>}
          <fieldset disabled={!canEdit(sec)} className="grid gap-s3">
            {active.startsWith('team_') && stats ? <>
              <TextArea label="Division summary" rows={3} value={value.summary ?? ''} onChange={(e) => set({ ...value, summary: e.target.value })} />
              {stats.teams.filter((t) => `team_${t.division_kind}` === active).map((t) => (
                <TextArea key={t.id} label={`${t.name}: what they worked on (one per line)`} help={`${t.tasks_done} tasks done · ${t.meetings} meetings · ${t.attendance ?? '–'}% attendance · ${t.members} members`} rows={4} value={value[t.id] ?? ''} onChange={(e) => set({ ...value, [t.id]: e.target.value })} />))}
            </> : <>
              {sec.list && <ListEditor fields={sec.list.fields} label={sec.list.label} items={value.items ?? (active === 'social' ? value.platforms : undefined) ?? []}
                onChange={(items) => set(active === 'social' ? { ...value, platforms: items } : { ...value, items })} folder={`reports/${report.id}`} />}
              {sec.fields?.map((f) => <FieldInput key={f.k} f={f} v={value[f.k]} onChange={(v) => set({ ...value, [f.k]: v })} folder={`reports/${report.id}`} />)}
            </>}
          </fieldset>
          {canEdit(sec) && <div className="rp-save"><Button loading={busy} disabled={dirty !== active} onClick={save}><Save size={16} aria-hidden="true" />{dirty === active ? 'Save section' : 'Saved'}</Button></div>}
        </div>
        <div className="rp-preview" aria-label="Preview">{stats ? <ReportSlides title={report.title} period={period} c={content} s={stats} /> : <Skeleton kind="slides" />}</div>
      </div>
    </div>
  );
}

function ListEditor({ fields, label, items, onChange, folder }: { fields: Field[]; label: string; items: C[]; onChange: (v: C[]) => void; folder: string }) {
  return <div className="grid gap-s3">
    {items.map((it, i) => (
      <div key={i} className="rp-item">
        <div className="rp-item__head"><b>{label} {i + 1}{it.title || it.name ? ` · ${it.title || it.name}` : ''}</b>
          <button type="button" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}><X size={15} /></button></div>
        {fields.map((f) => <FieldInput key={f.k} f={f} v={it[f.k]} folder={folder} onChange={(v) => onChange(items.map((x, j) => (j === i ? { ...x, [f.k]: v } : x)))} />)}
      </div>))}
    <div><Button small variant="secondary" onClick={() => onChange([...items, {}])}><Plus size={15} aria-hidden="true" />Add {label.toLowerCase()}</Button></div>
  </div>;
}

function FieldInput({ f, v, onChange, folder }: { f: Field; v: unknown; onChange: (v: unknown) => void; folder: string }) {
  const toast = useToast(); const [up, setUp] = useState(false);
  const upload = async (file: File | undefined, add: (url: string) => void) => {
    if (!file) return; setUp(true);
    try { add(await adminApi.uploadImage(file, folder as Parameters<typeof adminApi.uploadImage>[1])); } catch (e) { toast('bad', 'The photo didn’t upload.', (e as Error).message); } finally { setUp(false); }
  };
  if (f.type === 'photo' || f.type === 'photos') {
    const list = f.type === 'photo' ? (v ? [v as string] : []) : ((v as string[]) ?? []);
    const max = f.type === 'photo' ? 1 : f.max ?? 4;
    return <div className="grid gap-s2"><span className="tx-label">{f.label}</span>
      <div className="rp-photos">{list.map((src, i) => <span key={i}><img loading="lazy" decoding="async" src={src} alt="" /><button type="button" aria-label="Remove photo" onClick={() => onChange(f.type === 'photo' ? '' : list.filter((_, j) => j !== i))}><X size={13} /></button></span>)}
        {list.length < max && <label className="rp-photos__add">{up ? 'Uploading…' : <><ImagePlus size={18} aria-hidden="true" />Add</>}<input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0], (url) => onChange(f.type === 'photo' ? url : [...list, url]))} /></label>}
      </div></div>;
  }
  if (f.type === 'textarea' || f.type === 'lines') return <TextArea label={f.label} help={f.help} rows={f.type === 'lines' ? 4 : 3} value={(v as string) ?? ''} onChange={(e) => onChange(e.target.value)} />;
  return <TextInput label={f.label} placeholder={f.help} type={f.type === 'number' ? 'number' : 'text'} value={(v as string | number) ?? ''} onChange={(e) => onChange(f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />;
}
