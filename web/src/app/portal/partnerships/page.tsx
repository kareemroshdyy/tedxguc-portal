'use client';
// Partnerships: a database of sponsors and their contacts. The Chairman, the
// Operations Curator and the Partnerships Executive see everything; Partnerships
// Associates add sponsors and see only the ones they added.
import { Download, Mail, MessageCircle, Phone, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageTitle } from '@/components/Brand';
import { downloadCsv } from '@/components/portal/FinanceBits';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Check2, EmptyState, Modal, Select, Skeleton, TextArea, TextInput } from '@/components/ui';
import { INDUSTRIES, partnershipsApi, type PartnerLead, type PartnerLeadInput } from '@/lib/api/partnerships';
import { fmtShortDate } from '@/lib/format';
import { canUsePartnerships, leadsPartnerships } from '@/lib/roles';

const PAGE = 60;
// "Student discount offered: 20%" in the notes → "20%".
const discountOf = (r: PartnerLead) => r.notes?.match(/Student discount offered:\s*([^\n]+)/i)?.[1].trim() ?? null;
const telOf = (p: string | null) => (p && /\d{7,}/.test(p.replace(/\D/g, '')) ? p.replace(/[^\d+]/g, '') : null);
// WhatsApp wants the international number: Egyptian 01… → 201…
const waOf = (p: string | null) => { const t = telOf(p); if (!t) return null; const d = t.replace(/\D/g, ''); return d.startsWith('0') ? '2' + d : d; };

function QuickActions({ r }: { r: PartnerLead }) {
  const tel = telOf(r.phone), wa = waOf(r.phone);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const cls = 'tx-iconbtn';
  return (
    <span className="flex items-center gap-s1" onClick={stop}>
      {tel && <a className={cls} href={`tel:${tel}`} aria-label={`Call ${r.company}`} title="Call"><Phone size={16} /></a>}
      {wa && <a className={cls} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${r.company}`} title="WhatsApp"><MessageCircle size={16} /></a>}
      {r.email && <a className={cls} href={`mailto:${r.email}`} aria-label={`Email ${r.company}`} title="Email"><Mail size={16} /></a>}
    </span>
  );
}

export default function PartnershipsPage() {
  const { me, memberName } = usePortal();
  const toast = useToast();
  const lead = leadsPartnerships(me);
  const [rows, setRows] = useState<PartnerLead[] | null>(null);
  const [q, setQ] = useState('');
  const [industry, setIndustry] = useState('');
  const [by, setBy] = useState('');
  const [onlyDiscount, setOnlyDiscount] = useState(false);
  const [sort, setSort] = useState<'az' | 'new'>('az');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<PartnerLead | 'new' | null>(null);
  const load = useCallback(() => partnershipsApi.list().then(setRows).catch((e) => { setRows([]); toast('bad', 'Couldn’t load.', (e as Error).message); }), [toast]);
  useEffect(() => { if (canUsePartnerships(me)) load(); }, [load, me]);
  useEffect(() => { setLimit(PAGE); }, [q, industry, by, onlyDiscount, sort]);

  const who = (id: string | null) => (!id ? 'Former member' : id === me.id || id === 'me' ? 'You' : memberName(id));
  const all = rows ?? [];
  const adders = useMemo(() => [...new Set(all.map((r) => r.created_by ?? ''))], [all]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of all) m.set(r.industry ?? 'Other', (m.get(r.industry ?? 'Other') ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const nDiscount = useMemo(() => all.filter((r) => discountOf(r)).length, [all]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = all.filter((r) => (!industry || (r.industry ?? 'Other') === industry) && (!by || (r.created_by ?? '') === by) && (!onlyDiscount || discountOf(r))
      && (!needle || [r.company, r.contact_name, r.email, r.phone, r.industry, r.notes].some((v) => v?.toLowerCase().includes(needle))));
    return sort === 'az' ? [...list].sort((a, b) => a.company.localeCompare(b.company, undefined, { sensitivity: 'base' })) : list;
  }, [all, q, industry, by, onlyDiscount, sort]);

  if (!canUsePartnerships(me)) return <EmptyState title="Partnerships team only">The Chairman, the Operations Curator and the Partnerships team use this space.</EmptyState>;

  const exportCsv = () => downloadCsv('sponsors', ['Sponsor', 'Industry', 'Contact', 'Role', 'Phone', 'Email', 'Student discount', 'Links', 'Notes', 'Added by', 'Added'],
    shown.map((r) => [r.company, r.industry, r.contact_name, r.contact_role, r.phone, r.email, discountOf(r), r.links, r.notes, who(r.created_by), r.created_at.slice(0, 10)]));
  const page = shown.slice(0, limit);
  const contactLine = (r: PartnerLead) => [r.contact_name && (r.contact_role ? `${r.contact_name} · ${r.contact_role}` : r.contact_name)].filter(Boolean).join('');
  const chip = (label: string, n: number, value: string) => (
    <button key={label} type="button" onClick={() => setIndustry(value)} aria-pressed={industry === value}
      className={`shrink-0 inline-flex items-center gap-s2 h-[34px] px-s3 rounded-full border text-body-sm cursor-pointer whitespace-nowrap ${industry === value ? 'bg-[var(--ink)] text-[var(--surface-1)] border-[var(--ink)]' : 'bg-transparent text-ink-2 border-[var(--line-strong,var(--line))] hover:border-[var(--ink-3)]'}`}>
      {label}<span className={`text-caption ${industry === value ? 'opacity-70' : 'text-ink-3'}`}>{n}</span>
    </button>
  );

  return (
    <>
      <PageTitle label="Partnerships" title={lead ? 'Sponsors database' : 'My sponsors'} />
      {!lead && <p className="text-body text-ink-2 mb-s5 max-w-[640px]">Add the sponsors you reach out to. You see the ones you added; your Executive and Curator see everyone’s.</p>}
      <div className="grid gap-s4 min-w-0">
        {rows && rows.length > 0 && (
          <div className="grid grid-cols-3 gap-s2 max-w-[560px]">
            {[[String(all.length), 'Sponsors'], [String(nDiscount), 'Offer a discount'], [String(counts.length), 'Industries']].map(([n, l]) => (
              <div key={l} className="tx-card grid gap-[2px]" style={{ padding: '12px 14px' }}><span className="text-[24px] leading-[28px] font-bold">{n}</span><span className="text-caption text-ink-3">{l}</span></div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-s3">
          <Button onClick={() => setEditing('new')}><Plus aria-hidden="true" />Add sponsor</Button>
          <div className="min-w-[220px] flex-1 max-w-[420px] relative"><TextInput label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sponsor, contact, phone, notes…" /><Search size={16} className="absolute right-[14px] bottom-[14px] text-ink-3" aria-hidden="true" /></div>
          <div className="min-w-[150px]"><Select label="Sort" value={sort} onChange={(e) => setSort(e.target.value as 'az' | 'new')}><option value="az">A–Z</option><option value="new">Newest first</option></Select></div>
          {lead && adders.length > 1 && <div className="min-w-[170px]"><Select label="Added by" value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="">Everyone</option>{adders.map((id) => <option key={id} value={id}>{who(id || null)}</option>)}
          </Select></div>}
        </div>
        {counts.length > 1 && (
          <div className="flex gap-s2 overflow-x-auto pb-s1 -mx-s4 px-s4 md:mx-0 md:px-0 md:flex-wrap" role="group" aria-label="Industry">
            {chip('All', all.length, '')}
            {counts.map(([g, n]) => chip(g, n, g))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-s3">
          <Check2 label={`Offers a student discount (${nDiscount})`} checked={onlyDiscount} onChange={(e) => setOnlyDiscount(e.target.checked)} />
          <span className="flex items-center gap-s3">
            <span className="text-caption text-ink-3">{shown.length === all.length ? `${all.length} sponsors` : `${shown.length} of ${all.length}`}</span>
            {lead && !!shown.length && <Button variant="secondary" small onClick={exportCsv}><Download size={16} aria-hidden="true" />CSV</Button>}
          </span>
        </div>

        {rows === null ? <Skeleton kind="table" /> : !shown.length ? (
          <EmptyState title={rows.length ? 'No one matches.' : 'No sponsors yet.'}>{rows.length ? 'Try another search or filter.' : 'Add the first sponsor you’re talking to.'}</EmptyState>
        ) : (
          <>
            {/* Desktop: a compact table */}
            <div className="hidden lg:block tx-card overflow-x-auto" style={{ padding: 0 }}>
              <table className="tx-table">
                <thead><tr><th>Sponsor</th><th>Industry</th><th>Contact</th><th>Phone</th><th>Discount</th>{lead && <th>Added by</th>}<th aria-label="Actions" /></tr></thead>
                <tbody>
                  {page.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-[var(--surface-2)]" onClick={() => setEditing(r)}>
                      <td className="font-semibold text-[var(--ink)]">{r.company}</td>
                      <td className="text-caption">{r.industry ?? '—'}</td>
                      <td>{contactLine(r) || <span className="text-ink-3">—</span>}</td>
                      <td className="whitespace-nowrap tabular-nums">{r.phone ?? (r.email ? <span className="text-caption">{r.email}</span> : '—')}</td>
                      <td>{discountOf(r) ? <span className="tx-chip tx-chip--ok">{discountOf(r)}</span> : <span className="text-ink-3">—</span>}</td>
                      {lead && <td className="text-caption">{who(r.created_by)}</td>}
                      <td><QuickActions r={r} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Phone: cards */}
            <ul className="grid gap-s2 lg:hidden">
              {page.map((r) => (
                <li key={r.id} className="tx-card grid gap-s2" style={{ padding: '12px 14px' }} onClick={() => setEditing(r)}>
                  <span className="flex items-start justify-between gap-s2">
                    <span className="grid gap-[2px] min-w-0">
                      <span className="font-semibold">{r.company}</span>
                      <span className="text-caption text-ink-3">{[r.industry, lead ? `by ${who(r.created_by)}` : fmtShortDate(r.created_at)].filter(Boolean).join(' · ')}</span>
                    </span>
                    {discountOf(r) && <span className="tx-chip tx-chip--ok shrink-0">{discountOf(r)}</span>}
                  </span>
                  <span className="flex items-center justify-between gap-s2">
                    <span className="text-body-sm text-ink-2 min-w-0 truncate">{[contactLine(r), r.phone].filter(Boolean).join(' · ') || r.email || 'No contact yet'}</span>
                    <QuickActions r={r} />
                  </span>
                </li>
              ))}
            </ul>
            {shown.length > limit && <div className="justify-self-center"><Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>Show more ({shown.length - limit} left)</Button></div>}
          </>
        )}
      </div>
      {editing && <LeadModal row={editing === 'new' ? null : editing} canDelete={lead} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

const EMPTY: PartnerLeadInput = { company: '', industry: null, contact_name: null, contact_role: null, phone: null, email: null, links: null, notes: null };

function LeadModal({ row, canDelete, onClose, onSaved }: { row: PartnerLead | null; canDelete: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<PartnerLeadInput>(row ?? EMPTY);
  const [busy, setBusy] = useState<'save' | 'del' | null>(null);
  const set = (k: keyof PartnerLeadInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const clean = (v: string | null | undefined) => (v ?? '').trim() || null;
  const save = async () => {
    if (!f.company.trim()) { toast('bad', 'Add the sponsor name.'); return; }
    setBusy('save');
    try {
      await partnershipsApi.save({ id: row?.id, company: f.company.trim(), industry: clean(f.industry), contact_name: clean(f.contact_name), contact_role: clean(f.contact_role),
        phone: clean(f.phone), email: clean(f.email)?.toLowerCase() ?? null, links: clean(f.links), notes: clean(f.notes) });
      toast('ok', row ? 'Saved.' : 'Sponsor added.'); onSaved();
    } catch (e) { toast('bad', 'Not saved.', (e as Error).message); } finally { setBusy(null); }
  };
  const remove = async () => {
    if (!row || !confirm(`Delete ${row.company}? This can’t be undone.`)) return;
    setBusy('del');
    try { await partnershipsApi.remove(row.id); toast('ok', 'Deleted.'); onSaved(); }
    catch (e) { toast('bad', 'Not deleted.', (e as Error).message); } finally { setBusy(null); }
  };
  return (
    <Modal open onClose={onClose} title={row ? row.company : 'Add a sponsor'}
      actions={<>{row && canDelete && <Button variant="danger" onClick={remove} loading={busy === 'del'}><Trash2 size={16} aria-hidden="true" />Delete</Button>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy === 'save'}>Save</Button></>}>
      <div className="grid gap-s4">
        <div className="grid gap-s4 sm:grid-cols-2">
          <TextInput label="Sponsor (brand)" value={f.company} onChange={set('company')} />
          <Select label="Industry" value={f.industry ?? ''} onChange={set('industry')}>
            <option value="">Not set</option>{INDUSTRIES.map((g) => <option key={g} value={g}>{g}</option>)}
          </Select>
          <TextInput label="Contact person" value={f.contact_name ?? ''} onChange={set('contact_name')} />
          <TextInput label="Their role" value={f.contact_role ?? ''} onChange={set('contact_role')} placeholder="e.g. Marketing Manager" />
          <TextInput label="Phone / WhatsApp" type="tel" value={f.phone ?? ''} onChange={set('phone')} />
          <TextInput label="Email" type="email" value={f.email ?? ''} onChange={set('email')} />
        </div>
        <TextInput label="Links (website, Instagram, LinkedIn)" value={f.links ?? ''} onChange={set('links')} />
        <TextArea label="Notes" rows={4} value={f.notes ?? ''} onChange={set('notes')} placeholder="What you talked about, what they’re interested in, when to follow up…" />
      </div>
    </Modal>
  );
}
