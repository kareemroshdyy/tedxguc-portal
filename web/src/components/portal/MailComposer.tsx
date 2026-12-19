'use client';
// Write an email from one of the club's addresses (Chairman, Curators).
import { Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { Button, Check2, Modal, Select, TextArea, TextInput } from '@/components/ui';
import { mailApi, type MailSender } from '@/lib/api/mail';

export type Draft = { to?: string; subject?: string; message?: string; inquiry_id?: string | null; from?: string };
const split = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

export function MailComposer({ draft, onClose, onSent }: { draft: Draft | null; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [senders, setSenders] = useState<MailSender[]>([]);
  const [f, setF] = useState({ from: '', to: '', cc: '', bcc: '', subject: '', message: '', branded: false });
  const [showCc, setShowCc] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { mailApi.senders().then(setSenders).catch(() => setSenders([])); }, []);
  useEffect(() => {
    if (!draft) return;
    setF({ from: draft.from ?? '', to: draft.to ?? '', cc: '', bcc: '', subject: draft.subject ?? '', message: draft.message ?? '', branded: false });
    setShowCc(false);
  }, [draft]);
  const from = f.from || senders.find((s) => s.personal)?.address || senders[0]?.address || '';
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const send = async () => {
    setBusy(true);
    try {
      await mailApi.send({ from, to: split(f.to), cc: split(f.cc), bcc: split(f.bcc), subject: f.subject, message: f.message, branded: f.branded, inquiry_id: draft?.inquiry_id ?? null });
      toast('ok', 'Email sent.', draft?.inquiry_id ? 'The message is marked handled. Replies go to the address you sent from.' : 'Replies go to the address you sent from.');
      onSent(); onClose();
    } catch (e) { toast('bad', 'That didn’t send.', (e as Error).message); } finally { setBusy(false); }
  };
  const count = split(f.to).length + split(f.cc).length + split(f.bcc).length;

  return (
    <Modal open={!!draft} onClose={() => !busy && onClose()} title={draft?.inquiry_id ? 'Reply' : 'New email'}
      actions={<><Button variant="secondary" disabled={busy} onClick={onClose}>Discard</Button><Button loading={busy} disabled={!from || !split(f.to).length || !f.subject.trim() || !f.message.trim()} onClick={send}><Send size={16} aria-hidden="true" />Send{count > 1 ? ` to ${count}` : ''}</Button></>}>
      <div className="grid gap-s3">
        <Select label="From" value={from} onChange={set('from')} disabled={!senders.length}>
          {senders.map((s) => <option key={s.address} value={s.address}>{s.label} &lt;{s.address}&gt;</option>)}
        </Select>
        <TextInput label="To" value={f.to} onChange={set('to')} placeholder="name@gmail.com, another@gmail.com" autoComplete="off" />
        {showCc ? <>
          <TextInput label="Cc" value={f.cc} onChange={set('cc')} autoComplete="off" />
          <TextInput label="Bcc" value={f.bcc} onChange={set('bcc')} autoComplete="off" help="Bcc people don’t see each other." />
        </> : <div><button type="button" className="tx-link bg-transparent border-0 p-0 cursor-pointer text-body-sm" onClick={() => setShowCc(true)}>Add Cc or Bcc</button></div>}
        <TextInput label="Subject" value={f.subject} onChange={set('subject')} maxLength={200} />
        <TextArea label="Message" value={f.message} onChange={set('message')} rows={10} maxLength={20000} help="Leave an empty line between paragraphs. Your name and role are added at the end." />
        <Check2 label="Use the TEDxGUC email design (logo and colours)" checked={f.branded} onChange={(e) => setF((x) => ({ ...x, branded: e.target.checked }))} />
      </div>
    </Modal>
  );
}
