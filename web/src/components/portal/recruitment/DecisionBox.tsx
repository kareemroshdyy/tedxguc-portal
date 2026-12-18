'use client';
// The interview decision on an applicant: Accept, Reject or Reallocate.
// It only places them on the Accepted, Rejected or Reallocation list; nothing
// is sent to the applicant until the Chairman or a Curator acts on that list.
import { ArrowRightLeft, Check, Send, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Select, TextArea } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { canManageTeam } from '@/lib/roles';
import type { Application, Decision } from '@/lib/types';

export function decisionLabel(a: Application, teamName: (id: string) => string | undefined) {
  if (a.decision === 'accept') return `Accepted · ${teamName(a.decision_team_id ?? '') ?? ''}`;
  if (a.decision === 'reject') return 'Rejected';
  if (a.decision === 'reallocate') return `Reallocated → ${teamName(a.decision_team_id ?? '') ?? ''}`;
  return null;
}

export function DecisionBox({ app, decides, onChanged, onSendLinks, onBringBack }: {
  app: Application; decides: boolean; onChanged: () => void;
  onSendLinks: (ids: string[]) => Promise<void>; onBringBack: () => Promise<void>;
}) {
  const { me, team, teams } = usePortal();
  const toast = useToast();
  const [mode, setMode] = useState<'accept' | 'reallocate' | null>(null);
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = ['applied', 'screened', 'interview'].includes(app.stage);
  const name = (id: string) => team(id)?.name;
  // Accept into a team you run: their own choices first.
  const mine = teams.filter((t) => canManageTeam(me, t));
  const acceptInto = [...mine].sort((a, b) => rank(a.id) - rank(b.id));
  function rank(id: string) { const i = [...app.team_choices, app.decision_team_id].indexOf(id); return i < 0 ? 99 : i; }
  const others = teams.filter((t) => t.id !== app.team_choices[0]);

  const save = async (decision: Decision | null, teamId: string | null = null, text = '') => {
    setBusy(true);
    try {
      await recruitmentApi.setDecision(app.id, decision, teamId, text);
      toast('ok', decision === 'accept' ? `Added to Accepted (${name(teamId!)}).` : decision === 'reject' ? 'Added to Rejected.' : decision === 'reallocate' ? `Added to Reallocation (${name(teamId!)}).` : 'Decision cleared.',
        decision ? 'Nothing is sent to the applicant yet.' : undefined);
      setMode(null); onChanged();
    } catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="grid gap-s3 border-t border-line pt-s4">
      <h3 className="h4">Interview decision</h3>
      {app.decision && <div className="flex flex-wrap items-center gap-s2 text-body-sm">
        <span className={`tx-chip ${app.decision === 'accept' ? 'tx-chip--ok' : app.decision === 'reject' ? 'tx-chip--bad' : 'tx-chip--pending'}`}>{decisionLabel(app, name)}</span>
        {app.decision_note && <span className="text-ink-2">“{app.decision_note}”</span>}
        {open && <button type="button" className="tx-link inline-flex items-center gap-s1 bg-transparent border-0 cursor-pointer p-0" disabled={busy} onClick={() => save(null)}><Undo2 size={14} aria-hidden="true" />Undo</button>}
      </div>}
      {open ? <>
        <div className="grid grid-cols-3 gap-s2">
          <Button small disabled={busy || !acceptInto.length} onClick={() => { if (acceptInto.length === 1) void save('accept', acceptInto[0].id); else { setPick(acceptInto[0]?.id ?? ''); setMode('accept'); } }}><Check aria-hidden="true" />Accept</Button>
          <Button small variant="danger" disabled={busy} onClick={() => save('reject')}><X aria-hidden="true" />Reject</Button>
          <Button small variant="secondary" disabled={busy} onClick={() => { setPick(''); setNote(''); setMode('reallocate'); }}><ArrowRightLeft aria-hidden="true" />Reallocate</Button>
        </div>
        {mode === 'accept' && <div className="tx-card tx-card--outline grid gap-s3">
          <Select label="Accept into" value={pick} onChange={(e) => setPick(e.target.value)}>{acceptInto.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          <Button small loading={busy} disabled={!pick} onClick={() => save('accept', pick)}><Check aria-hidden="true" />Add to Accepted</Button>
        </div>}
        {mode === 'reallocate' && <div className="tx-card tx-card--outline grid gap-s3">
          <Select label="Which team do you see them in?" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a team</option>{others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          <TextArea label="Why this team? (optional)" maxLength={1000} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Strong writer, would fit Campaigns" />
          <p className="text-caption text-ink-3">They go on the Reallocation list, which the whole board can see. Any executive can accept them into their team.</p>
          <Button small loading={busy} disabled={!pick} onClick={() => save('reallocate', pick, note)}><ArrowRightLeft aria-hidden="true" />Add to Reallocation</Button>
        </div>}
        <p className="text-caption text-ink-3">The applicant is not told anything yet. The Chairman or a Curator sends the emails from the Accepted and Rejected lists.</p>
        {decides && ['applied', 'screened'].includes(app.stage) && <div><Button small variant="secondary" onClick={() => onSendLinks([app.id])}><Send aria-hidden="true" />Email booking link</Button></div>}
      </> : app.stage === 'rejected' && decides ? <div><Button small variant="secondary" onClick={onBringBack}>Bring back to interview</Button></div>
        : <p className="text-body-sm text-ink-3">{app.stage === 'accepted' ? 'A member now.' : app.stage === 'withdrawn' ? 'Withdrawn.' : app.rejection_notified_at ? 'Rejected. The rejection email was sent.' : 'Rejected.'}</p>}
    </section>
  );
}
