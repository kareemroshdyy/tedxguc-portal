'use client';
// Add an applicant by hand: walk-ins, or people who couldn't use the QR form.
// Optionally books one of their first team's free interview times.
import { UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Modal, Select, TextInput } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { fmtDate, fmtTime } from '@/lib/format';
import { GUC_MAJORS } from '@/lib/recruitment';
import { canManageTeam } from '@/lib/roles';
import type { InterviewSlot } from '@/lib/types';

const EMPTY = { name: '', gucId: '', email: '', phone: '+20 ', major: '', first: '', second: '', slot: '' };

export function AddApplicant({ cycleId, onAdded }: { cycleId: string; onAdded: () => void }) {
  const { me, teams } = usePortal();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [slots, setSlots] = useState<InterviewSlot[]>([]);
  const [busy, setBusy] = useState(false);
  const mine = teams.filter((t) => canManageTeam(me, t));
  useEffect(() => { if (open) recruitmentApi.listSlots().then(setSlots).catch(() => setSlots([])); }, [open]);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const first = f.first || (mine.length === 1 ? mine[0].id : '');
  const free = useMemo(() => slots.filter((s) => s.cycle_id === cycleId && s.team_id === first && !s.application_id && Date.parse(s.starts_at) > Date.now())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at)), [slots, cycleId, first]);
  const ok = f.name.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) && first;

  const save = async () => {
    setBusy(true);
    try {
      await recruitmentApi.addApplicant({ cycle_id: cycleId, name: f.name.trim(), email: f.email.trim(), phone: f.phone.replace(/^\+20\s*$/, '').trim(), guc_id: f.gucId.trim(), major: f.major,
        team_ids: f.second ? [first, f.second] : [first], slot_id: f.slot || null });
      toast('ok', `${f.name.trim().split(' ')[0]} added.`, f.slot ? 'Their interview time is booked. No email was sent.' : 'They show as No time yet. No email was sent.');
      setOpen(false); setF(EMPTY); onAdded();
    } catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(false); }
  };

  if (!mine.length || !cycleId) return null;
  return <>
    <Button small onClick={() => setOpen(true)}><UserPlus size={16} aria-hidden="true" />Add applicant</Button>
    <Modal open={open} onClose={() => !busy && setOpen(false)} title="Add an applicant"
      actions={<><Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!ok} onClick={save}><UserPlus size={16} aria-hidden="true" />Add</Button></>}>
      <div className="grid gap-s3 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextInput label="Full name" value={f.name} onChange={set('name')} autoComplete="off" /></div>
        <TextInput label="GUC ID" value={f.gucId} onChange={set('gucId')} placeholder="58-12345" />
        <Select label="Major" value={f.major} onChange={set('major')}><option value="">Choose</option>{GUC_MAJORS.map((m) => <option key={m} value={m}>{m}</option>)}</Select>
        <TextInput label="Email" type="email" value={f.email} onChange={set('email')} autoComplete="off" />
        <TextInput label="Phone" type="tel" value={f.phone} onChange={set('phone')} autoComplete="off" />
        <Select label="1st choice" value={first} onChange={(e) => setF((x) => ({ ...x, first: e.target.value, slot: '', second: x.second === e.target.value ? '' : x.second }))}>
          {mine.length > 1 && <option value="">Choose</option>}{mine.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <Select label="2nd choice" value={f.second} onChange={set('second')}>
          <option value="">None</option>{teams.filter((t) => t.id !== first).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <div className="sm:col-span-2"><Select label="Interview time (optional)" value={f.slot} onChange={set('slot')} disabled={!first}>
          <option value="">{free.length ? 'No time yet' : 'No free times for this team'}</option>
          {free.map((s) => <option key={s.id} value={s.id}>{fmtDate(s.starts_at)}, {fmtTime(s.starts_at)}{s.location ? ` · ${s.location}` : ''}</option>)}
        </Select></div>
        <p className="sm:col-span-2 text-caption text-ink-3">No email is sent. One application per email or phone number in a round still applies.</p>
      </div>
    </Modal>
  </>;
}
