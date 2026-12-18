'use client';
// The three decision lists. Accepted and Rejected show the people the viewer
// can see; Reallocation shows everyone to the whole board. Only the Chairman
// and Curators send the emails from here.
import { Check, Mail, Phone, Send, UserCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Modal, Select, Skeleton } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { canManageTeam } from '@/lib/roles';
import type { Application, ReallocatedApplicant } from '@/lib/types';

type Mode = 'accepted' | 'rejected' | 'reallocation';
const openStage = (a: Pick<Application, 'stage'>) => ['applied', 'screened', 'interview'].includes(a.stage);

export function DecisionLists({ mode }: { mode: Mode }) {
  const { me, team, teams } = usePortal();
  const toast = useToast();
  const lead = me.role === 'chairman' || me.role === 'curator';
  const [apps, setApps] = useState<Application[] | null>(null);
  const [moved, setMoved] = useState<ReallocatedApplicant[] | null>(null);
  const [teamFilter, setTeamFilter] = useState('');
  const [confirm, setConfirm] = useState<null | 'reject' | 'members'>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    if (mode === 'reallocation') recruitmentApi.reallocationList().then(setMoved).catch(() => setMoved([]));
    else recruitmentApi.listApplications().then(setApps).catch(() => setApps([]));
  }, [mode]);
  useEffect(() => { load(); }, [load]);

  const mine = teams.filter((t) => canManageTeam(me, t));
  const name = (id?: string | null) => (id ? team(id)?.name ?? '' : '');
  const rows = useMemo(() => {
    if (mode === 'reallocation') return (moved ?? []).filter((a) => !teamFilter || a.decision_team_id === teamFilter || a.team_choices[0] === teamFilter);
    const list = (apps ?? []).filter((a) => mode === 'accepted' ? a.decision === 'accept' || a.stage === 'accepted' : (a.decision === 'reject' && openStage(a)) || a.stage === 'rejected');
    const teamOf = (a: Application) => mode === 'accepted' ? a.accepted_team_id ?? a.decision_team_id : a.team_choices[0];
    return list.filter((a) => (!teamFilter || teamOf(a) === teamFilter) && (lead || canManageTeam(me, team(teamOf(a) ?? ''))));
  }, [mode, apps, moved, teamFilter, lead, me, team]);

  const toEmail = mode === 'accepted' ? [] : rows.filter((a) => !('stage' in a) || !(a as Application).rejection_notified_at).map((a) => a.id);
  const toMembers = mode === 'accepted' ? (rows as Application[]).filter((a) => a.stage !== 'accepted').map((a) => a.id) : [];

  const sendRejections = async () => {
    setBusy('reject');
    try {
      const r = await recruitmentApi.rejectByEmail(toEmail);
      toast('ok', `Rejection email sent to ${r.sent} applicant${r.sent === 1 ? '' : 's'} in Bcc.`, r.skipped ? `${r.skipped} skipped: not in your division, or already emailed.` : 'You get the copy in your inbox.');
      setConfirm(null); load();
    } catch (e) { toast('bad', 'That didn’t send.', (e as Error).message); } finally { setBusy(null); }
  };
  const makeMembers = async () => {
    setBusy('members');
    try {
      const r = await recruitmentApi.finalizeAccepted(toMembers);
      toast(r.failed ? 'warn' : 'ok', `${r.done} new member${r.done === 1 ? '' : 's'} added.`, r.failed ? `${r.failed} could not be added. Try them again.` : 'Each one gets a welcome email to set up their portal account.');
      setConfirm(null); load();
    } catch (e) { toast('bad', 'That didn’t work.', (e as Error).message); } finally { setBusy(null); }
  };
  const takeInto = async (a: ReallocatedApplicant, teamId: string) => {
    setBusy(a.id);
    try { await recruitmentApi.setDecision(a.id, 'accept', teamId); toast('ok', `${a.applicant_name} added to Accepted (${name(teamId)}).`); load(); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(null); }
  };

  const loading = mode === 'reallocation' ? moved === null : apps === null;
  const shownTeams = lead || mode === 'reallocation' ? teams : mine;
  const intro = {
    accepted: 'Everyone accepted in an interview. Nothing has been sent to them yet: the Chairman or a Curator makes them members, which emails each one a welcome.',
    rejected: 'Everyone rejected in an interview. The Chairman or a Curator sends one rejection email to all of them, with each person in Bcc.',
    reallocation: 'Applicants a team sees in another team. The whole board can see this list. Accept someone into your team, or the Chairman and Curators reject the ones left.',
  }[mode];

  return (
    <div className="grid gap-s4">
      <p className="text-body-sm text-ink-2 max-w-[70ch]">{intro}</p>
      <div className="flex flex-wrap items-end gap-s3">
        {shownTeams.length > 1 && <div className="min-w-[220px]"><Select label="Team" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
          <option value="">All teams</option>{shownTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></div>}
        {lead && mode === 'accepted' && toMembers.length > 0 && <Button onClick={() => setConfirm('members')}><UserCheck aria-hidden="true" />Make members and send welcome ({toMembers.length})</Button>}
        {lead && mode !== 'accepted' && toEmail.length > 0 && <Button variant="danger" onClick={() => setConfirm('reject')}><Send aria-hidden="true" />Send rejection email ({toEmail.length})</Button>}
      </div>

      {loading ? <Skeleton h={240} /> : !rows.length ? <EmptyState title="Nobody here yet.">{mode === 'reallocation' ? 'When a team reallocates an applicant, they show here for the whole board.' : 'Decisions made on the Applicants list show here.'}</EmptyState> : (
        <ul className="grid gap-s2">
          {rows.map((a) => {
            const app = a as Application; const ra = a as ReallocatedApplicant;
            return (
              <li key={a.id} className="tx-card grid gap-s2" style={{ padding: '12px 16px' }}>
                <div className="flex flex-wrap items-start justify-between gap-s2">
                  <div className="grid min-w-0">
                    <span className="font-semibold">{a.applicant_name}</span>
                    <span className="text-caption text-ink-3">{a.team_choices.map((t, i) => `${i + 1}. ${name(t)}`).join('  ')}</span>
                  </div>
                  {mode === 'accepted' && <Chip kind="ok">{name(app.accepted_team_id ?? app.decision_team_id)}{app.stage === 'accepted' ? ' · member' : ''}</Chip>}
                  {mode === 'rejected' && <Chip kind={app.rejection_notified_at ? 'void' : 'bad'}>{app.rejection_notified_at ? 'Email sent' : 'Not emailed yet'}</Chip>}
                  {mode === 'reallocation' && <Chip kind="pending">Seen for {name(ra.decision_team_id)}</Chip>}
                </div>
                <div className="flex flex-wrap gap-x-s4 gap-y-s1 text-body-sm">
                  <a className="tx-link inline-flex items-center gap-s1 [overflow-wrap:anywhere]" href={`mailto:${a.applicant_email}`}><Mail size={14} aria-hidden="true" />{a.applicant_email}</a>
                  {mode !== 'rejected' && a.applicant_phone && <a className="tx-link inline-flex items-center gap-s1" href={`tel:${a.applicant_phone.replace(/\s/g, '')}`}><Phone size={14} aria-hidden="true" />{a.applicant_phone}</a>}
                </div>
                {mode === 'reallocation' && <>
                  {(ra.decision_note || ra.decision_by_name) && <p className="text-body-sm text-ink-2">{ra.decision_note ? `“${ra.decision_note}”` : ''}{ra.decision_by_name ? ` · ${ra.decision_by_name}` : ''}</p>}
                  {mine.length > 0 && <div className="flex flex-wrap gap-s2">
                    {[...mine].sort((x, y) => (y.id === ra.decision_team_id ? 1 : 0) - (x.id === ra.decision_team_id ? 1 : 0)).slice(0, me.role === 'chairman' ? 3 : mine.length).map((t) =>
                      <Button key={t.id} small variant={t.id === ra.decision_team_id ? 'primary' : 'secondary'} loading={busy === a.id} disabled={!!busy} onClick={() => takeInto(ra, t.id)}><Check aria-hidden="true" />Accept into {t.name}</Button>)}
                  </div>}
                </>}
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={confirm === 'reject'} onClose={() => !busy && setConfirm(null)} title={`Send the rejection email to ${toEmail.length}?`}
        actions={<><Button variant="secondary" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" loading={busy === 'reject'} onClick={sendRejections}><Send aria-hidden="true" />Send to {toEmail.length}</Button></>}>
        <div className="grid gap-s3 text-body-sm">
          <p className="text-ink-2">One email goes to you, with {mode === 'reallocation' ? 'everyone on this list who was not taken by a team' : 'everyone on this list'} in Bcc, so they don’t see each other. They then show as not selected on their application page. This can’t be undone.</p>
          <div className="tx-card grid gap-s2"><p className="font-semibold">Thank you for applying.</p><p className="text-ink-2">Thank you for applying to TEDxGUC and for the time you gave us in your interview. We had many strong applicants and could not offer you a place this time. We hope to see you at our events, and we would love to see you apply again next season.</p></div>
          {teamFilter && <p className="text-ink-3">Only {name(teamFilter)} is shown. Pick All teams to email everyone.</p>}
        </div>
      </Modal>
      <Modal open={confirm === 'members'} onClose={() => !busy && setConfirm(null)} title={`Make ${toMembers.length} applicant${toMembers.length === 1 ? '' : 's'} members?`}
        actions={<><Button variant="secondary" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button><Button loading={busy === 'members'} onClick={makeMembers}><UserCheck aria-hidden="true" />Make members</Button></>}>
        <p className="text-body-sm text-ink-2">Each one joins the team they were accepted into as an Associate and gets a welcome email with a code to set up their portal account. That’s {toMembers.length} email{toMembers.length === 1 ? '' : 's'}, so check today’s email limit first.</p>
      </Modal>
    </div>
  );
}
