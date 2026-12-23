'use client';
// The three decision lists. Accepted and Rejected show the people the viewer
// can see; Reallocation shows everyone to the whole board. Only the Chairman
// and Curators send the emails from here.
import { Check, Download, Mail, Phone, Send, UserCheck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Modal, Select, Skeleton } from '@/components/ui';
import { Paged } from '@/components/Paged';
import { recruitmentApi } from '@/lib/api/phase2b';
import { canManageTeam } from '@/lib/roles';
import { fmtDate } from '@/lib/format';
import { downloadXlsx } from '@/lib/xlsx';
import type { Application, ReallocatedApplicant } from '@/lib/types';

type Mode = 'accepted' | 'rejected' | 'reallocation';
const openStage = (a: Pick<Application, 'stage'>) => ['applied', 'screened', 'interview'].includes(a.stage);

export function DecisionLists({ mode }: { mode: Mode }) {
  const { me, team, teams, memberName } = usePortal();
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
  // Moves them to the Rejected list; the email is sent from there.
  const rejectOne = async (a: ReallocatedApplicant) => {
    setBusy(a.id);
    try { await recruitmentApi.setDecision(a.id, 'reject'); toast('ok', `${a.applicant_name} moved to Rejected.`, 'No email is sent until the rejection email goes out.'); load(); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(null); }
  };

  // Branded Excel of this list as shown. With All teams, one tab for everyone plus one per team.
  const download = async () => {
    const tidy = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/\b\p{Ll}/gu, (c) => c.toUpperCase());
    const base = [{ header: '#', width: 6 }, { header: 'Name', width: 28 }, { header: 'GUC ID', width: 12 }, { header: 'Major', width: 26 }, { header: 'Email', width: 36 }, { header: 'Phone', width: 17 }, { header: '1st choice', width: 26 }, { header: '2nd choice', width: 26 }];
    const extra = {
      accepted: [{ header: 'Accepted into', width: 26 }, { header: 'Accepted by', width: 22 }, { header: 'Decided on', width: 14 }, { header: 'Member', width: 10 }],
      rejected: [{ header: 'Rejected by', width: 22 }, { header: 'Decided on', width: 14 }, { header: 'Rejection email', width: 16 }],
      reallocation: [{ header: 'Seen for', width: 26 }, { header: 'Why', width: 40 }, { header: 'Reallocated by', width: 22 }, { header: 'Date', width: 14 }],
    }[mode];
    const day = (iso?: string | null) => (iso ? fmtDate(iso) : '');
    const rowOf = (a: Application | ReallocatedApplicant, i: number) => {
      const x = a as Application; const r = a as ReallocatedApplicant;
      const head = [i + 1, tidy(a.applicant_name), a.answers?.guc_id ?? '', a.answers?.major ?? '', a.applicant_email, a.applicant_phone ?? '', name(a.team_choices[0]), name(a.team_choices[1])];
      if (mode === 'accepted') return [...head, name(x.accepted_team_id ?? x.decision_team_id), x.decision_by ? memberName(x.decision_by) : '', day(x.decision_at), x.stage === 'accepted' ? 'Yes' : 'Not yet'];
      if (mode === 'rejected') return [...head, x.decision_by ? memberName(x.decision_by) : '', day(x.decision_at), x.rejection_notified_at ? `Sent ${day(x.rejection_notified_at)}` : 'Not sent'];
      return [...head, name(r.decision_team_id), r.decision_note ?? '', r.decision_by_name ?? '', day(r.decision_at)];
    };
    const label = { accepted: 'Accepted', rejected: 'Rejected', reallocation: 'Reallocation' }[mode];
    const sub = (n: number) => `${n} applicant${n === 1 ? '' : 's'} · exported ${fmtDate(new Date().toISOString(), { year: true })}`;
    const teamOf = (a: Application | ReallocatedApplicant) => mode === 'accepted' ? (a as Application).accepted_team_id ?? (a as Application).decision_team_id : mode === 'reallocation' ? (a as ReallocatedApplicant).decision_team_id : a.team_choices[0];
    const sheets = [{ title: teamFilter ? `${name(teamFilter)}: ${label}` : label, subtitle: sub(rows.length), sheetName: teamFilter ? name(teamFilter) : `All ${label.toLowerCase()}`, columns: [...base, ...extra], rows: rows.map(rowOf) }];
    if (!teamFilter) for (const t of shownTeams) {
      const list = rows.filter((a) => teamOf(a) === t.id);
      if (list.length) sheets.push({ title: `${t.name}: ${label}`, subtitle: sub(list.length), sheetName: t.name, columns: [...base, ...extra], rows: list.map(rowOf) });
    }
    try { await downloadXlsx(`TEDxGUC ${label.toLowerCase()} - ${teamFilter ? name(teamFilter) : 'all teams'}`, sheets); }
    catch (e) { toast('bad', 'Download failed.', (e as Error).message); }
  };
  const loading = mode === 'reallocation' ? moved === null : apps === null;
  const shownTeams = lead || mode === 'reallocation' ? teams : mine;
  // Accepted, all teams: one section per team, in team order across the pages.
  const byTeam = mode === 'accepted' && !teamFilter;
  const acceptedInto = (a: (typeof rows)[number]) => (a as Application).accepted_team_id ?? (a as Application).decision_team_id;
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
        {rows.length > 0 && <Button variant="secondary" onClick={download}><Download aria-hidden="true" />Download Excel</Button>}
        {lead && mode === 'accepted' && toMembers.length > 0 && <Button onClick={() => setConfirm('members')}><UserCheck aria-hidden="true" />Make members and send welcome ({toMembers.length})</Button>}
        {lead && mode !== 'accepted' && toEmail.length > 0 && <Button variant="danger" onClick={() => setConfirm('reject')}><Send aria-hidden="true" />Send rejection email ({toEmail.length})</Button>}
      </div>

      {loading ? <Skeleton kind="rows" n={8} /> : !rows.length ? <EmptyState title="Nobody here yet.">{mode === 'reallocation' ? 'When a team reallocates an applicant, they show here for the whole board.' : 'Decisions made on the Applicants list show here.'}</EmptyState> : (
        <Paged list={byTeam ? shownTeams.flatMap((t) => rows.filter((a) => acceptedInto(a) === t.id)) : rows} resetKey={`${mode}|${teamFilter}`}>{(items) => <div className="grid gap-s5">{(byTeam ? shownTeams.map((t) => ({ id: t.id, name: t.name, list: items.filter((a) => acceptedInto(a) === t.id) })) : [{ id: '', name: '', list: items }]).filter((g) => g.list.length).map((g) => <section key={g.id || 'all'} className="grid gap-s2">
          {g.name && <h3 className="h4 flex items-baseline gap-s2">{g.name}<span className="text-body-sm text-ink-3 font-normal">{rows.filter((a) => acceptedInto(a) === g.id).length} accepted</span></h3>}
        <ul className="grid gap-s2">
          {g.list.map((a) => {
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
                    {[...ra.team_choices, ra.decision_team_id].some((id) => canManageTeam(me, team(id))) && <Button small variant="danger" loading={busy === a.id} disabled={!!busy} onClick={() => rejectOne(ra)}><X aria-hidden="true" />Reject</Button>}
                  </div>}
                </>}
              </li>
            );
          })}
        </ul></section>)}</div>}</Paged>
      )}

      <Modal open={confirm === 'reject'} onClose={() => !busy && setConfirm(null)} title={`Send the rejection email to ${toEmail.length}?`}
        actions={<><Button variant="secondary" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" loading={busy === 'reject'} onClick={sendRejections}><Send aria-hidden="true" />Send to {toEmail.length}</Button></>}>
        <div className="grid gap-s3 text-body-sm">
          <p className="text-ink-2">One email goes to you, with {mode === 'reallocation' ? 'everyone on this list who was not taken by a team' : 'everyone on this list'} in Bcc, so they don’t see each other. They then show as not selected on their application page. This can’t be undone.</p>
          <div className="tx-card grid gap-s2"><p className="font-semibold">Thank You For Applying!</p><p className="text-ink-2">Dear Applicant,</p><p className="text-ink-2">Thank you for the genuine time and effort you put into applying for TEDxGUC. After careful consideration and a very tough selection process, we regret to let you know that we won’t be moving forward with your application for this year.</p><p className="text-ink-2">Thank you again for wanting to be part of what we’re building. You’re always part of the TEDxGUC community, and we’d love to welcome you at our upcoming events this year. Wishing you all the best!</p><p className="text-ink-2">Best,<br />TEDxGUC’27</p></div>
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
