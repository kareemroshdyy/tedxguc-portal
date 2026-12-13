'use client';
// Guest application (FR-4.2), kept short: name, GUC ID, email, phone,
// major, first-choice team and second preference. No account needed.
import { Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Turnstile } from '@/components/Turnstile';
import { useToast } from '@/components/Toast';
import { Button, Check2, Select, TextArea, TextInput } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { GUC_MAJORS } from '@/lib/recruitment';
import { fmtDate, fmtTime } from '@/lib/format';
import type { Cycle, Position, SlotView, Team } from '@/lib/types';

// Teams that reached their applicant limit can only be a second preference.
export function ApplyForm({ cycle, positions, teams, full = [] }: { cycle: Cycle; positions: Position[]; teams: Team[]; full?: string[] }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', gucId: '', email: '', phone: '+20 ', major: '', first: '', second: '' });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [captchaAttempt, setCaptchaAttempt] = useState(0);
  const [token, setToken] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'teams' | 'form' | 'slot'>('teams');
  const [status, setStatus] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? '';
  const open = positions.filter((p) => p.is_open);
  const choices = [f.first, f.second].filter(Boolean);
  // Teams can still add their own questions; most rounds have none.
  const questions = choices.flatMap((t) => open.find((p) => p.team_id === t)?.questions.map((q) => ({ ...q, team: t })) ?? []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (step === 'teams') {
      if (!f.first) err.first = 'Pick the team you want most.';
      setErrors(err);
      if (!Object.keys(err).length) setStep('form');
      return;
    }
    if (!f.name.trim()) err.name = 'Enter your full name.';
    if (!/^\d{1,3}-\d{3,6}$/.test(f.gucId.trim())) err.gucId = 'Enter your GUC ID, like 49-12345.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) err.email = 'Enter your Gmail, like name@gmail.com.';
    if (f.phone.replace(/\D/g, '').length < 10) err.phone = 'Enter your phone number.';
    if (!f.major) err.major = 'Pick your major.';
    if (!f.first) err.first = 'Pick the team you want most.';
    if (!f.second) err.second = 'Pick a second preference.';
    for (const q of questions) if (q.required && !answers[q.id]?.trim()) err[q.id] = 'This one is required.';
    if (!consent) err.consent = 'Tick the box to continue.';
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const res = await recruitmentApi.apply({
        cycle_id: cycle.id, name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(),
        team_ids: f.second === 'none' ? [f.first] : [f.first, f.second],
        answers: { ...answers, guc_id: f.gucId.trim(), major: f.major }, cv_path: null, consent, turnstile_token: token,
      });
      setStatus(res.status_token); setStep('slot'); setBusy(false); window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (x) {
      if ((x as { code?: string }).code === 'gmail_only') setErrors({ email: (x as Error).message });
      setToken(undefined); setCaptchaAttempt((n) => n + 1);
      toast('bad', "That didn't send.", (x as Error).message);
      setBusy(false);
    }
  };

  if (step === 'slot') return <SlotStep token={status} team={teamName(f.first)} name={f.name.trim().split(' ')[0]} />;

  return (
    <form className="tx-card grid gap-s4 max-w-[720px]" onSubmit={submit} noValidate>
      <p className="tx-label">{step === 'teams' ? 'Step 1 of 3 · Choose your team' : 'Step 2 of 3 · About you'}</p>
      <p className="text-body-sm text-ink-3">One application per recruitment round. An email or phone number already used in this round cannot be used again, even after withdrawing.</p>
      {step === 'teams' ? <>
        <div className="join-teams" role="group" aria-label="Choose your team">
          {open.map((p) => {
            const isFull = full.includes(p.team_id);
            return <button key={p.team_id} type="button" disabled={isFull} className="join-team"
              onClick={() => { setF((x) => ({ ...x, first: p.team_id, second: x.second === p.team_id ? '' : x.second })); setErrors({}); setStep('form'); }}>
              <span>{teamName(p.team_id)}</span>{isFull && <small>No interview times left</small>}
            </button>;
          })}
        </div>
        {errors.first && <p className="tx-help text-bad" role="alert">{errors.first}</p>}
      </> : <>
      <p className="text-body-sm text-ink-2">{teamName(f.first)}{f.second && f.second !== 'none' ? ' - Second preference: ' + teamName(f.second) : ''}</p>
      <div><Button type="button" small variant="ghost" onClick={() => setStep('teams')}>Change first-choice team</Button></div>
      <TextInput label="Full name" value={f.name} onChange={set('name')} autoComplete="name" error={errors.name} />
      <div className="grid gap-s4 grid-cols-1 sm:grid-cols-2">
        <TextInput label="GUC ID" value={f.gucId} onChange={set('gucId')} placeholder="49-12345" inputMode="text" error={errors.gucId} />
        <Select label="Major" value={f.major} onChange={set('major')} error={errors.major}>
          <option value="">Choose</option>
          {GUC_MAJORS.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
        <TextInput label="Gmail" type="email" value={f.email} onChange={set('email')} autoComplete="email" placeholder="name@gmail.com" error={errors.email} help="Use your Gmail, not your GUC email. Your interview details come here." />
        <TextInput label="Phone / WhatsApp" type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" error={errors.phone} />
        <div className="sm:col-span-2">
          <Select label="What is your second team preference?" value={f.second} onChange={set('second')} error={errors.second}>
            <option value="">Choose</option>
            {open.filter((p) => p.team_id !== f.first).map((p) => <option key={p.team_id} value={p.team_id}>{teamName(p.team_id)}</option>)}
            <option value="none">No second preference</option>
          </Select>
        </div>
      </div>
      {f.first && open.find((p) => p.team_id === f.first)?.description && (
        <p className="text-body-sm text-ink-2">{teamName(f.first)}: {open.find((p) => p.team_id === f.first)?.description}</p>
      )}
      {questions.map((q) => {
        const label = `${teamName(q.team)}: ${q.label}${q.required ? '' : ' (optional)'}`;
        const setA = (v: string) => setAnswers((a) => ({ ...a, [q.id]: v }));
        return q.kind === 'textarea'
          ? <TextArea key={q.id} label={label} value={answers[q.id] ?? ''} onChange={(e) => setA(e.target.value)} error={errors[q.id]} rows={3} />
          : <TextInput key={q.id} label={label} type={q.kind === 'url' ? 'url' : 'text'} value={answers[q.id] ?? ''} onChange={(e) => setA(e.target.value)} error={errors[q.id]} />;
      })}
      <div className={errors.consent ? 'tx-field is-error' : ''}>
        <Check2 checked={consent} onChange={(e) => setConsent(e.target.checked)}
          label={<>TEDxGUC may keep my application to review it. It’s deleted 6 months after this round unless I join. <Link href="/privacy" className="tx-link">Privacy notice</Link></>} />
        {errors.consent && <p className="tx-help mt-s1" role="alert">{errors.consent}</p>}
      </div>
      <Turnstile resetKey={captchaAttempt} onToken={setToken} />
      <Button type="submit" block loading={busy}><Send aria-hidden="true" />Continue to interview times</Button>
      </>}
    </form>
  );
}

// Step 3: pick a day, then a time, then confirm. A confirmation pops up and
// the email (with every detail and the interview QR) follows.
function SlotStep({ token, team, name }: { token: string; team: string; name: string }) {
  const toast = useToast();
  const [slots, setSlots] = useState<SlotView[] | null>(null);
  const [day, setDay] = useState('');
  const [pick, setPick] = useState<SlotView | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SlotView | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); return recruitmentApi.getApplication(token).then((a) => setSlots(a?.open_slots ?? [])).catch(() => setFailed(true)); };
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const days = useMemo(() => {
    const m = new Map<string, SlotView[]>();
    const seen = new Set<string>();
    for (const s of slots ?? []) { if (seen.has(s.starts_at)) continue; seen.add(s.starts_at); const k = dayKey(s.starts_at); m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.entries()];
  }, [slots]);
  const book = async () => {
    if (!pick) return;
    setBusy(true);
    try { await recruitmentApi.bookSlot(token, pick.slot_id); setDone(pick); }
    catch (e) { toast('bad', 'That time didn’t go through.', (e as Error).message); setPick(null); load(); }
    finally { setBusy(false); }
  };
  return (
    <div className="tx-card grid gap-s4">
      <p className="tx-label">Step 3 of 3 · Your interview with {team}</p>
      {failed ? <div className="grid gap-s3"><p className="text-ink-2">Your application is saved, but the times didn’t load.</p><div><Button type="button" variant="secondary" onClick={load}>Load the times again</Button></div></div> : slots === null ? <p className="text-ink-2">Loading the times…</p> : !days.length ? (
        <p className="text-ink-2">Your application is in. There are no free interview times for this team right now. Come back to this join page, fill in the same details and you can pick a time once more open.</p>
      ) : <>
        <div className="grid gap-s2">
          <span className="font-semibold">Pick a day</span>
          <div className="join-chips">{days.map(([k, list]) => <button key={k} type="button" aria-pressed={day === k} className={'join-chip' + (day === k ? ' is-on' : '')} onClick={() => { setDay(k); setPick(null); }}>{fmtDate(list[0].starts_at)}<small>{list.length} time{list.length > 1 ? 's' : ''}</small></button>)}</div>
        </div>
        {day && <div className="grid gap-s2">
          <span className="font-semibold">Pick a time</span>
          <div className="join-chips">{days.find(([k]) => k === day)?.[1].map((s) => <button key={s.slot_id} type="button" aria-pressed={pick?.slot_id === s.slot_id} className={'join-chip' + (pick?.slot_id === s.slot_id ? ' is-on' : '')} onClick={() => setPick(s)}>{fmtTime(s.starts_at)}</button>)}</div>
        </div>}
        <Button block disabled={!pick} loading={busy} onClick={book}>{pick ? `Book ${fmtDate(pick.starts_at)} at ${fmtTime(pick.starts_at)}` : 'Pick a day and a time'}</Button>
      </>}
      {done && (
        <div className="orient-pop" role="dialog" aria-modal="true" aria-labelledby="join-pop-t">
          <div className="orient-pop__card">
            <div className="orient-pop__dot" aria-hidden="true"><svg viewBox="0 0 24 24" width="44" height="44"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
            <p className="orient-pop__k">Interview · {team}</p>
            <h2 id="join-pop-t" className="orient-pop__t">You’re in, {name}</h2>
            <div className="orient-pop__when">
              <div><span>Day</span><b>{fmtDate(done.starts_at)}</b></div>
              <div><span>Time</span><b>{fmtTime(done.starts_at)}–{fmtTime(done.ends_at)}</b></div>
              {done.location && <div><span>Place</span><b>{done.location}</b></div>}
            </div>
            <p className="orient-pop__note">Check your email: we sent all your details and a QR code. Show it at your interview.</p>
          </div>
        </div>
      )}
    </div>
  );
}
