'use client';
// Inquiry inbox (FR-1.6). Partner leads go to the Operations leads and the
// Partnerships team; contact messages go to the Chairman and Curators.
import { Check, Mail, PenSquare, Phone, Reply, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { PageTitle } from '@/components/Brand';
import { usePortal } from '@/components/portal/PortalContext';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Segmented, Skeleton } from '@/components/ui';
import { adminApi, type Inquiry } from '@/lib/api/admin';
import { mailApi, type MailMessage } from '@/lib/api/mail';
import { MailComposer, type Draft } from '@/components/portal/MailComposer';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { canOpenInbox, seesContactInquiries, seesPartnerInquiries } from '@/lib/roles';

type Kind = 'all' | 'partner' | 'contact';
type Status = 'new' | 'handled';

export default function InboxPage() {
  const { me, memberName } = usePortal();
  const toast = useToast();
  const [rows, setRows] = useState<Inquiry[] | null>(null);
  const both = seesPartnerInquiries(me) && seesContactInquiries(me);
  const [kind, setKind] = useState<Kind>('all');
  const [status, setStatus] = useState<Status>('new');
  const [busy, setBusy] = useState<string | null>(null);
  const writer = seesContactInquiries(me); // Chairman and Curators send from the portal
  const [box, setBox] = useState<'messages' | 'replies' | 'sent'>('messages');
  const [replies, setReplies] = useState<MailMessage[] | null>(null);
  const [sent, setSent] = useState<MailMessage[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const loadSent = useCallback(() => { mailApi.sent().then(setSent).catch(() => setSent([])); mailApi.replies().then(setReplies).catch(() => setReplies([])); }, []);
  const unread = (replies ?? []).filter((r) => !r.read_at).length;
  useEffect(() => { if (writer) loadSent(); }, [writer, loadSent]);

  const load = useCallback(() => { adminApi.listInquiries().then(setRows).catch(() => setRows([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (!canOpenInbox(me)) return <EmptyState title="Not your inbox">Partner leads go to Operations and Partnerships; contact messages go to the Chairman and Curators.</EmptyState>;
  if (!rows) return <Skeleton h={300} />;

  const shown = rows.filter((r) => r.status === status && (kind === 'all' || r.kind === kind));
  const newCount = rows.filter((r) => r.status === 'new').length;
  const mark = async (r: Inquiry, handled: boolean) => {
    setBusy(r.id);
    try {
      await adminApi.markInquiry(r.id, handled);
      toast('ok', handled ? 'Marked handled' : 'Moved back to new');
      load();
    } catch (e) {
      toast('bad', 'Couldn’t update', (e as Error).message);
    } finally { setBusy(null); }
  };
  const subject = (r: Inquiry) => encodeURIComponent(r.kind === 'partner' ? `TEDxGUC partnership${r.company ? ` · ${r.company}` : ''}` : 'Your message to TEDxGUC');

  return (
    <>
      <PageTitle label={both ? 'Inbox' : seesPartnerInquiries(me) ? 'Inbox · Partner leads' : 'Inbox · Contact'} count={newCount} title={writer ? 'Mail' : 'Messages'} />
      {writer && <div className="flex flex-wrap items-center gap-s3 mb-s4">
        <div className="w-full sm:w-[420px]"><Segmented label="Mailbox" value={box} onChange={setBox} options={[{ value: 'messages', label: 'Website messages' }, { value: 'replies', label: unread ? `Replies (${unread})` : 'Replies' }, { value: 'sent', label: 'Sent' }]} /></div>
        <Button onClick={() => setDraft({})}><PenSquare size={16} aria-hidden="true" />New email</Button>
      </div>}
      <MailComposer draft={draft} onClose={() => setDraft(null)} onSent={() => { load(); loadSent(); }} />
      {writer && box === 'replies' ? <ReplyList rows={replies} sent={sent ?? []} onReply={setDraft} onRead={loadSent} /> : writer && box === 'sent' ? <SentList rows={sent} name={memberName} /> : <>
      <div className="flex flex-wrap gap-s3 mb-s5">
        <div className="w-full sm:w-[260px]"><Segmented label="Status" value={status} onChange={setStatus} options={[{ value: 'new', label: `New (${newCount})` }, { value: 'handled', label: 'Handled' }]} /></div>
        {both && <div className="w-full sm:w-[340px]"><Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'partner', label: 'Partners' }, { value: 'contact', label: 'Contact' }]} /></div>}
      </div>
      {shown.length === 0 ? (
        <EmptyState title={status === 'new' ? 'All caught up' : 'Nothing handled yet'}>{status === 'new' ? 'New messages from the website land here.' : 'Messages you mark handled move here.'}</EmptyState>
      ) : (
        <ul className="grid gap-s3 max-w-[820px]">
          {shown.map((r) => (
            <li key={r.id} className="tx-card grid gap-s3">
              <div className="flex flex-wrap items-start justify-between gap-s2">
                <div className="grid gap-s1 min-w-0">
                  <span className="font-semibold">{r.name}{r.company ? <span className="text-ink-2"> · {r.company}</span> : null}</span>
                  <span className="caption tx-faint" title={fmtDateTime(r.created_at)}>{fmtRelative(r.created_at)}</span>
                </div>
                <Chip kind={r.kind === 'partner' ? 'pending' : 'soft'}>{r.kind === 'partner' ? 'Partner lead' : 'Contact'}</Chip>
              </div>
              <p className="whitespace-pre-line">{r.message}</p>
              <div className="flex flex-wrap items-center gap-x-s4 gap-y-s1 text-body-sm">
                <a href={`mailto:${r.email}?subject=${subject(r)}`} className="inline-flex items-center gap-s1 [overflow-wrap:anywhere]"><Mail size={16} aria-hidden="true" />{r.email}</a>
                {r.phone && <a href={`tel:${r.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-s1"><Phone size={16} aria-hidden="true" />{r.phone}</a>}
              </div>
              <div className="flex flex-wrap items-center gap-s2">
                {writer && <Button small variant="secondary" onClick={() => setDraft({ to: r.email, subject: r.kind === 'partner' ? `TEDxGUC partnership${r.company ? ` · ${r.company}` : ''}` : 'Your message to TEDxGUC', message: `Dear ${r.name.split(' ')[0]},\n\n\n\n---\nYour message:\n${r.message}`, inquiry_id: r.id, from: r.kind === 'partner' ? 'partnerships@tedxguc.org' : undefined })}><Reply size={16} aria-hidden="true" />Reply</Button>}
                {r.status === 'new' ? (
                  <Button small loading={busy === r.id} onClick={() => mark(r, true)}><Check size={16} aria-hidden="true" />Mark handled</Button>
                ) : (
                  <>
                    <span className="caption tx-faint">Handled by {r.handled_by ? memberName(r.handled_by) : 'someone'}</span>
                    <Button small variant="ghost" loading={busy === r.id} onClick={() => mark(r, false)}><RotateCcw size={16} aria-hidden="true" />Reopen</Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      </>}
    </>
  );
}

function SentList({ rows, name }: { rows: MailMessage[] | null; name: (id: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows) return <Skeleton h={240} />;
  if (!rows.length) return <EmptyState title="Nothing sent yet">Emails you send from the portal show here.</EmptyState>;
  return (
    <ul className="grid gap-s2 max-w-[820px]">
      {rows.map((m) => (
        <li key={m.id} className="tx-card grid gap-s2">
          <button type="button" className="grid gap-s1 text-left bg-transparent border-0 p-0 cursor-pointer text-ink" onClick={() => setOpen(open === m.id ? null : m.id)}>
            <span className="flex flex-wrap justify-between gap-s2"><span className="font-semibold">{m.subject}</span><span className="caption tx-faint" title={fmtDateTime(m.created_at)}>{fmtRelative(m.created_at)}</span></span>
            <span className="text-caption text-ink-3 [overflow-wrap:anywhere]">From {m.from_address} · To {[...m.to_addresses, ...m.cc_addresses].join(', ')}{m.bcc_addresses.length ? ` · ${m.bcc_addresses.length} in Bcc` : ''}{m.sent_by ? ` · by ${name(m.sent_by)}` : ''}</span>
          </button>
          {open === m.id && <p className="whitespace-pre-line text-body-sm text-ink-2 border-t border-line pt-s2">{m.body}</p>}
        </li>
      ))}
    </ul>
  );
}

function ReplyList({ rows, sent, onReply, onRead }: { rows: MailMessage[] | null; sent: MailMessage[]; onReply: (d: Draft) => void; onRead: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows) return <Skeleton h={240} />;
  if (!rows.length) return <EmptyState title="No replies yet">When someone replies to an email sent from the portal, it shows here.</EmptyState>;
  const toggle = (m: MailMessage) => { setOpen(open === m.id ? null : m.id); if (!m.read_at) void mailApi.markRead(m.id).then(onRead).catch(() => {}); };
  return (
    <ul className="grid gap-s2 max-w-[820px]">
      {rows.map((m) => {
        const orig = sent.find((s) => s.id === m.reply_to_id);
        const who = (m.from_address.match(/<([^>]+)>/)?.[1] ?? m.from_address).trim();
        return (
          <li key={m.id} className="tx-card grid gap-s2">
            <button type="button" className="grid gap-s1 text-left bg-transparent border-0 p-0 cursor-pointer text-ink" onClick={() => toggle(m)}>
              <span className="flex flex-wrap justify-between gap-s2"><span className={m.read_at ? '' : 'font-semibold'}>{m.read_at ? '' : '● '}{m.subject}</span><span className="caption tx-faint" title={fmtDateTime(m.created_at)}>{fmtRelative(m.created_at)}</span></span>
              <span className="text-caption text-ink-3 [overflow-wrap:anywhere]">From {m.from_address}{orig ? ` · reply to your email from ${orig.from_address}` : ''}</span>
            </button>
            {open === m.id && <>
              <p className="whitespace-pre-line text-body-sm text-ink-2 border-t border-line pt-s2">{m.body}</p>
              <div><Button small variant="secondary" onClick={() => onReply({ to: who, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, from: orig?.from_address, message: '\n\n---\n' + m.body.slice(0, 2000) })}><Reply size={16} aria-hidden="true" />Reply</Button></div>
            </>}
          </li>
        );
      })}
    </ul>
  );
}
