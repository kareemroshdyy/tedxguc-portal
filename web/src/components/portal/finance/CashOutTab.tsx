'use client';
// Cash (FR-12.2, FR-12.3, FR-12.8), for L&P Executives and finance admins.
// Cash out: every entry gets a number (CO-2027-0001), a fatora (flagged if
// missing) and one-tap paperwork. Cash in: money received in cash (CI-…), no VAT.
// Cash taken out of the bank shows here as Cash in automatically.
import { ArrowDownLeft, ArrowUpRight, Ban, Eye, FileText, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Modal, Segmented, Select, Skeleton, TextArea, TextInput } from '@/components/ui';
import { Paged } from '@/components/Paged';
import { api } from '@/lib/api';
import { financeApi } from '@/lib/api/phase2';
import { fmtShortDate } from '@/lib/format';
import type { ExpenseRequest, PayMethod, Transaction, TxEvent } from '@/lib/types';
import { ExpensePack } from './ExpensePack';
import { isFinanceAdmin } from '@/lib/roles';
import { FatoraChip, FatoraUpload, Money, PaperworkLinks, UploadArea } from '../FinanceBits';

export function CashOutTab() {
  const { me, team } = usePortal();
  const canTickUni = me.role === 'chairman' || isFinanceAdmin(me);
  const toast = useToast();
  const [list, setList] = useState<Transaction[] | null>(null);
  const [view, setView] = useState<'out' | 'in'>('out');
  const [filter, setFilter] = useState<'all' | 'missing' | 'unpaid'>('all');
  const [adding, setAdding] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [docs, setDocs] = useState<Record<string, { expense_form_url: string | null; memo_url: string | null }>>({});
  const [voiding, setVoiding] = useState<Transaction | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pack, setPack] = useState<Transaction[]>([]);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const removeFatora = async (t: Transaction) => {
    if (!confirm(`Remove the fatora from ${t.doc_number}? It will show as “No fatora” until you upload one again.`)) return;
    try { await financeApi.removeFatora(t.id); toast('ok', 'Fatora removed.'); load(); } catch (e) { toast('bad', 'Couldn’t remove it.', (e as Error).message); }
  };
  const viewFatora = async (t: Transaction) => {
    const url = t.fatora_path ? await financeApi.openFile(t.fatora_path).catch(() => null) : null;
    if (url) window.open(url, '_blank', 'noopener'); else toast('bad', 'Couldn’t open the fatora.');
  };

  const load = useCallback(() => financeApi.listTransactions().then((x) => setList(x.filter((t) => t.kind === 'cash_out' || t.kind === 'cash_in'))).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);


  const outs = (list ?? []).filter((t) => t.kind === 'cash_out');
  const ins = (list ?? []).filter((t) => t.kind === 'cash_in');
  const sum = (xs: Transaction[]) => xs.filter((t) => t.status !== 'void').reduce((a, t) => a + t.amount_net, 0);
  const missing = outs.filter((t) => !t.fatora_path && t.status !== 'void').length;
  const owed = outs.filter((t) => t.fatora_path && !t.uni_received_at && t.status !== 'void');
  const shown = view === 'in' ? ins : outs.filter((t) => filter === 'all' || (filter === 'missing' ? (!t.fatora_path && t.status !== 'void') : owed.includes(t)));
  const tickUni = async (t: Transaction, v: boolean) => {
    try { await financeApi.setUniReceived(t.id, v); load(); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); }
  };

  return (
    <div className="grid gap-s5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-s2">
        <div className="tx-card tx-kpi"><span className="tx-label">Cash in this season</span><span className="money"><Money value={sum(ins)} /></span></div>
        <div className="tx-card tx-kpi"><span className="tx-label">Cash out this season</span><span className="money"><Money value={-sum(outs)} /></span></div>
        <div className="tx-card tx-kpi"><span className="tx-label">Missing fatora</span><span className={`stat tx-num ${missing ? 'text-bad' : ''}`}>{missing}</span><span className="caption tx-faint">{missing ? 'Upload them before the month closes' : 'All receipts in'}</span></div>
        <button type="button" onClick={() => { setView('out'); setFilter('unpaid'); }} className="tx-card tx-kpi text-left cursor-pointer border-0"><span className="tx-label">Not received from uni</span><span className={`money ${owed.length ? 'text-bad' : ''}`}><Money value={owed.reduce((a, t) => a + t.amount_gross, 0)} /></span><span className="caption tx-faint">{owed.length ? `${owed.length} with a fatora, not paid back yet` : 'Everything paid back'}</span></button>
      </div>
      <div className="flex flex-wrap items-center gap-s3">
        <Button onClick={() => setReceiving(true)}><ArrowDownLeft aria-hidden="true" />Cash in</Button>
        <Button variant="secondary" onClick={() => setAdding(true)}><ArrowUpRight aria-hidden="true" />Cash out</Button>
        <div className="w-[240px]"><Segmented label="Show" value={view} onChange={setView} options={[{ value: 'out', label: 'Cash out' }, { value: 'in', label: 'Cash in' }]} /></div>
        {view === 'out' && <div className="w-[380px] max-w-full"><Segmented label="Fatora" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'missing', label: `No fatora ${missing}` }, { value: 'unpaid', label: `Not received ${owed.length}` }]} /></div>}
      </div>

      {list === null ? <Skeleton kind="rows" /> : shown.length === 0 ? <EmptyState title="No money moved.">{view === 'in' ? 'Cash received, and cash taken out of the bank, appears here.' : 'Cash outs and their fatoras appear here.'}</EmptyState> : (
        <Paged list={shown} resetKey={`${view}|${filter}`}>{(items) => <ul className="grid gap-s2">
          {items.map((t) => (
            <li key={t.id} className="tx-card grid gap-s3" style={t.status === 'void' ? { opacity: 0.6 } : undefined}>
              <div className="flex flex-wrap items-start justify-between gap-s2">
                <div className="flex items-start gap-s3 min-w-0">
                {t.kind === 'cash_out' && t.status !== 'void' && <input type="checkbox" className="mt-[4px] w-[20px] h-[20px] shrink-0 accent-[var(--red,#e62b1e)] cursor-pointer" aria-label={`Select ${t.doc_number}`} checked={picked.has(t.id)} onChange={() => toggle(t.id)} />}
                <div className="grid min-w-0">
                  <span className="code text-ink-3">{t.doc_number}</span>
                  <span className="font-semibold">{t.item ?? (t.kind === 'cash_in' ? 'Cash in' : 'Cash out')}</span>
                  <span className="text-caption text-ink-3">{t.supplier ?? 'No supplier'} · {team(t.team_id)?.name ?? 'No team'} · {fmtShortDate(t.occurred_on)}</span>
                </div>
                </div>
                <span className="money"><Money value={t.kind === 'cash_in' ? t.amount_net : -t.amount_net} /></span>
              </div>
              <div className="flex flex-wrap items-center gap-s2">
                {t.status === 'void' ? <Chip kind="void">Void · {t.void_reason}</Chip> : t.kind === 'cash_out' ? <FatoraChip t={t} /> : t.linked_id ? <span className="tx-chip tx-chip--soft">From the bank</span> : <span className="tx-chip tx-chip--soft">No VAT</span>}
                {t.kind === 'cash_out' && t.status !== 'void' && t.fatora_path && (canTickUni
                  ? <label className={`tx-chip ${t.uni_received_at ? 'tx-chip--ok' : 'tx-chip--warn'} cursor-pointer gap-s2`}><input type="checkbox" className="w-[16px] h-[16px] accent-[var(--ok)]" checked={!!t.uni_received_at} onChange={(e) => tickUni(t, e.target.checked)} />{t.uni_received_at ? `Received from uni · ${fmtShortDate(t.uni_received_at.slice(0, 10))}` : 'Not received from uni'}</label>
                  : <Chip kind={t.uni_received_at ? 'ok' : 'pending'}>{t.uni_received_at ? 'Received from uni' : 'Not received from uni'}</Chip>)}
                {t.expense_request_id && <span className="tx-chip tx-chip--soft">From a request</span>}
                {t.expense_form_path && <span className="tx-chip tx-chip--soft">Paperwork made</span>}
              </div>
              {t.status !== 'void' && t.kind === 'cash_in' && !t.linked_id && (
                <div className="flex flex-wrap gap-s2"><Button small variant="ghost" onClick={() => setVoiding(t)}><Ban aria-hidden="true" />Void</Button></div>
              )}
              {t.status !== 'void' && t.kind === 'cash_out' && (
                <div className="flex flex-wrap gap-s2">
                  {!t.fatora_path && <FatoraUpload onFile={async (f) => { await financeApi.attachFatora(t.id, f); load(); }} />}
                  {t.fatora_path && <Button small variant="ghost" onClick={() => viewFatora(t)}><Eye aria-hidden="true" />View fatora</Button>}
                  {t.fatora_path && <FatoraUpload label="Replace fatora" onFile={async (f) => { await financeApi.attachFatora(t.id, f); toast('ok', 'Fatora replaced.'); load(); }} />}
                  {t.fatora_path && <Button small variant="ghost" onClick={() => removeFatora(t)}><Trash2 aria-hidden="true" />Remove fatora</Button>}
                  <Button small variant="secondary" onClick={() => setPack([t])}><FileText aria-hidden="true" />Expense form + memo</Button>
                  <Button small variant="ghost" onClick={() => setVoiding(t)}><Ban aria-hidden="true" />Void</Button>
                </div>
              )}
              {docs[t.id] && <PaperworkLinks urls={docs[t.id]} />}
            </li>
          ))}
        </ul>}</Paged>
      )}

      {picked.size > 0 && (
        <div className="sticky bottom-s4 z-10 tx-card flex flex-wrap items-center justify-between gap-s3" style={{ padding: '12px 16px', boxShadow: '0 8px 30px rgba(0,0,0,.35)' }}>
          <span className="text-body-sm"><b>{picked.size}</b> selected · EGP {outs.filter((t) => picked.has(t.id)).reduce((a, t) => a + t.amount_gross, 0).toLocaleString('en-US')}</span>
          <span className="flex gap-s2">
            <Button small variant="ghost" onClick={() => setPicked(new Set())}><X aria-hidden="true" />Clear</Button>
            <Button small onClick={() => setPack(outs.filter((t) => picked.has(t.id)))}><FileText aria-hidden="true" />Create expense form + memo</Button>
          </span>
        </div>
      )}
      <ExpensePack txns={pack} onClose={() => setPack([])} />
      <NewCashOut open={adding} onClose={() => setAdding(false)} onSaved={(t, urls) => { setAdding(false); if (urls) setDocs((d) => ({ ...d, [t.id]: urls })); load(); }} />
      <NewCashIn open={receiving} onClose={() => setReceiving(false)} onSaved={() => { setReceiving(false); setView('in'); load(); }} />
      <VoidModal txn={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); load(); }} />
    </div>
  );
}

function NewCashOut({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (t: Transaction, urls?: { expense_form_url: string | null; memo_url: string | null }) => void }) {
  const { teams, team } = usePortal();
  const toast = useToast();
  const [requests, setRequests] = useState<ExpenseRequest[]>([]);
  const [events, setEvents] = useState<TxEvent[]>([]);
  const [requestId, setRequestId] = useState('');
  const [item, setItem] = useState('');
  const [supplier, setSupplier] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [teamId, setTeamId] = useState('');
  const [eventId, setEventId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [fatora, setFatora] = useState<File | null>(null);
  const [makeDocs, setMakeDocs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    financeApi.listExpenseRequests().then((x) => setRequests(x.filter((r) => r.status === 'approved'))).catch(() => {});
    api.listEvents('all').then(setEvents).catch(() => {});
  }, [open]);

  const pick = (rid: string) => {
    setRequestId(rid);
    const r = requests.find((x) => x.id === rid);
    if (r) { setItem(r.item); setAmount(String(r.amount_egp)); setTeamId(r.team_id); setEventId(r.event_id ?? ''); }
  };

  const save = async () => {
    const n = Number(amount);
    if (!item.trim() || !(n > 0)) { setError('Add what was bought and the amount.'); return; }
    setBusy(true);
    try {
      const t = await financeApi.createTransaction({
        kind: 'cash_out', method, amount_gross: n, item: item.trim(), supplier: supplier.trim() || undefined,
        description: notes.trim() || undefined, team_id: teamId || null, event_id: eventId || null,
        expense_request_id: requestId || null, occurred_on: date,
      });
      if (fatora) await financeApi.attachFatora(t.id, fatora);
      let urls;
      if (makeDocs) urls = await financeApi.makePaperwork(t.id).catch(() => undefined);
      toast('ok', `${t.doc_number} recorded.`, fatora ? (urls ? 'Fatora attached; expense form and memo ready.' : 'Fatora attached.') : 'No fatora yet: it’s flagged until you add one.');
      setRequestId(''); setItem(''); setSupplier(''); setAmount(''); setNotes(''); setFatora(null); setError(null);
      onSaved({ ...t, fatora_path: fatora ? 'uploaded' : null }, urls);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Cash out"
      actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="grid gap-s4">
        {requests.length > 0 && (
          <Select label="Bought for an approved request? (optional)" value={requestId} onChange={(e) => pick(e.target.value)}>
            <option value="">No request</option>
            {requests.map((r) => <option key={r.id} value={r.id}>{r.item} · EGP {r.amount_egp.toLocaleString('en-US')} · {team(r.team_id)?.name}</option>)}
          </Select>
        )}
        <TextInput label="Item" value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. Water bottles (500)" />
        <div className="grid gap-s4 sm:grid-cols-2">
          <TextInput label="Amount (EGP)" type="number" inputMode="decimal" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <TextInput label="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          <Select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
            <option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="instapay">InstaPay</option><option value="telda">Telda</option>
          </Select>
          <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Select label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          <Select label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">No event</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </Select>
        </div>
        <UploadArea file={fatora} onPick={setFatora} />
        <TextArea label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        <label className="tx-check"><input type="checkbox" checked={makeDocs} onChange={(e) => setMakeDocs(e.target.checked)} /><span>Make the expense form and memo now</span></label>
        {error && <p className="tx-help" style={{ color: 'var(--bad)' }} role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

function NewCashIn({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { teams } = usePortal();
  const toast = useToast();
  const [events, setEvents] = useState<TxEvent[]>([]);
  const [what, setWhat] = useState('');
  const [from, setFrom] = useState('');
  const [amount, setAmount] = useState('');
  const [teamId, setTeamId] = useState('');
  const [eventId, setEventId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) api.listEvents('all').then(setEvents).catch(() => {}); }, [open]);
  const save = async () => {
    const n = Number(amount);
    if (!what.trim() || !(n > 0)) { setError('Add what the money is for and the amount.'); return; }
    setBusy(true);
    try {
      const t = await financeApi.createTransaction({
        kind: 'cash_in', method: 'cash', amount_gross: n, item: what.trim(), supplier: from.trim() || undefined,
        description: notes.trim() || undefined, team_id: teamId || null, event_id: eventId || null, occurred_on: date,
      });
      toast('ok', `${t.doc_number} recorded.`, `EGP ${n.toLocaleString('en-US', { minimumFractionDigits: 2 })} added to cash. No VAT on cash.`);
      setWhat(''); setFrom(''); setAmount(''); setNotes(''); setError(null);
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Cash in"
      actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="grid gap-s4">
        <TextInput label="What for" value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. Merch sold at the booth" />
        <div className="grid gap-s4 sm:grid-cols-2">
          <TextInput label="Amount (EGP)" type="number" inputMode="decimal" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <TextInput label="Received from (optional)" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Select label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          <Select label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">No event</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </Select>
        </div>
        <TextArea label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        <p className="text-caption text-ink-3">Cash in has no VAT. Cash taken out of the bank is added here automatically when you record a Bank out “to cash”.</p>
        {error && <p className="tx-help" style={{ color: 'var(--bad)' }} role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

export function VoidModal({ txn, onClose, onDone }: { txn: Transaction | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!txn || !reason.trim()) return;
    setBusy(true);
    try { await financeApi.voidTransaction(txn.id, reason.trim()); toast('ok', `${txn.doc_number} voided.`, 'It stays in the cashbook and the audit log.'); setReason(''); onDone(); }
    catch (e) { toast('bad', 'That didn’t void.', (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!txn} onClose={onClose} title={txn ? `Void ${txn.doc_number} (EGP ${txn.amount_gross.toLocaleString('en-US')})?` : ''}
      actions={<><Button variant="secondary" onClick={onClose}>Keep it</Button><Button variant="danger" onClick={go} loading={busy} disabled={!reason.trim()}>Void</Button></>}>
      <p className="text-ink-2 mb-s3">Money is never deleted. A voided entry stays visible, is left out of balances, and the reason is kept.</p>
      <TextInput label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice" />
    </Modal>
  );
}
