'use client';
// Write an email from one of the club's addresses (Chairman, Curators).
// Shown in the Mail page's reading pane, like a new message in Outlook.
import { Paperclip, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { Button } from '@/components/ui';
import { mailApi, type MailSender } from '@/lib/api/mail';

export type Draft = { to?: string; subject?: string; message?: string; inquiry_id?: string | null; from?: string };
const split = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

function Row({ label, children, right }: { label: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <label className="mail-row">
      <span className="mail-row__label">{label}</span>
      <span className="mail-row__field">{children}</span>
      {right}
    </label>
  );
}

export function MailComposer({ draft, onClose, onSent }: { draft: Draft; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [senders, setSenders] = useState<MailSender[]>([]);
  const [f, setF] = useState({ from: draft.from ?? '', to: draft.to ?? '', cc: '', bcc: '', subject: draft.subject ?? '', message: draft.message ?? '', branded: false });
  const [showCc, setShowCc] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { mailApi.senders().then(setSenders).catch(() => setSenders([])); }, []);
  const from = f.from || senders.find((s) => s.personal)?.address || senders[0]?.address || '';
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const count = split(f.to).length + split(f.cc).length + split(f.bcc).length;

  const send = async () => {
    setBusy(true);
    try {
      await mailApi.send({ from, to: split(f.to), cc: split(f.cc), bcc: split(f.bcc), subject: f.subject, message: f.message, branded: f.branded, inquiry_id: draft.inquiry_id ?? null });
      toast('ok', 'Email sent.', draft.inquiry_id ? 'The message is marked handled.' : undefined);
      onSent(); onClose();
    } catch (e) { toast('bad', 'That didn’t send.', (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="mail-compose">
      <div className="mail-compose__bar">
        <Button small loading={busy} disabled={!from || !split(f.to).length || !f.subject.trim() || !f.message.trim()} onClick={send}><Send size={15} aria-hidden="true" />Send{count > 1 ? ` (${count})` : ''}</Button>
        <Button small variant="ghost" disabled={busy} onClick={onClose}><X size={15} aria-hidden="true" />Discard</Button>
        <span className="mail-compose__hint"><Paperclip size={14} aria-hidden="true" />No attachments yet</span>
      </div>
      <Row label="From">
        <select value={from} onChange={set('from')} disabled={!senders.length}>
          {senders.map((s) => <option key={s.address} value={s.address}>{s.label} &lt;{s.address}&gt;</option>)}
        </select>
      </Row>
      <Row label="To" right={!showCc ? <button type="button" className="mail-row__more" onClick={() => setShowCc(true)}>Cc Bcc</button> : undefined}>
        <input value={f.to} onChange={set('to')} placeholder="name@gmail.com, another@gmail.com" autoComplete="off" />
      </Row>
      {showCc && <>
        <Row label="Cc"><input value={f.cc} onChange={set('cc')} autoComplete="off" /></Row>
        <Row label="Bcc"><input value={f.bcc} onChange={set('bcc')} autoComplete="off" placeholder="They won’t see each other" /></Row>
      </>}
      <Row label="Subject"><input value={f.subject} onChange={set('subject')} maxLength={200} placeholder="Add a subject" /></Row>
      <textarea className="mail-compose__body" value={f.message} onChange={set('message')} maxLength={20000} placeholder="Write your message. Leave an empty line between paragraphs." aria-label="Message" />
      <div className="mail-compose__foot">
        <label className="mail-compose__check"><input type="checkbox" checked={f.branded} onChange={(e) => setF((x) => ({ ...x, branded: e.target.checked }))} />TEDxGUC design (logo and colours)</label>
        <span>Your name and role are added at the end.</span>
      </div>
    </div>
  );
}
