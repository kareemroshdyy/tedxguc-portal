'use client';
// Mail, laid out like Outlook: folders, the list, and a reading pane.
// Website messages: partner leads go to the Operations leads and Partnerships;
// contact messages to the Chairman and Curators. The Chairman and Curators
// also write emails, read replies and see what was sent (Mail page).
import { ArrowLeft, Check, Inbox, Mail, MessageSquareReply, PenSquare, Phone, Reply, RotateCcw, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePortal } from '@/components/portal/PortalContext';
import { MailComposer, type Draft } from '@/components/portal/MailComposer';
import { useToast } from '@/components/Toast';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { Paged } from '@/components/Paged';
import { adminApi, type Inquiry } from '@/lib/api/admin';
import { mailApi, type MailMessage } from '@/lib/api/mail';
import { fmtDateTime } from '@/lib/format';
import { canOpenInbox, seesContactInquiries } from '@/lib/roles';

type Folder = 'inbox' | 'replies' | 'sent' | 'handled';
type Item =
  | { kind: 'inquiry'; id: string; who: string; subject: string; preview: string; at: string; unread: boolean; data: Inquiry }
  | { kind: 'mail'; id: string; who: string; subject: string; preview: string; at: string; unread: boolean; data: MailMessage };

const short = (iso: string) => {
  const d = new Date(iso); const now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true })
    : d.toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric', month: 'short' });
};
const nameOf = (addr: string) => addr.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? addr.replace(/<|>/g, '');
const emailOf = (addr: string) => (addr.match(/<([^>]+)>/)?.[1] ?? addr).trim();
const initials = (s: string) => s.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

export default function MailPage() {
  const { me, memberName } = usePortal();
  const toast = useToast();
  const writer = seesContactInquiries(me); // Chairman and Curators write from the portal
  const [inquiries, setInquiries] = useState<Inquiry[] | null>(null);
  const [replies, setReplies] = useState<MailMessage[]>([]);
  const [sent, setSent] = useState<MailMessage[]>([]);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(() => {
    adminApi.listInquiries().then(setInquiries).catch(() => setInquiries([]));
    if (writer) { mailApi.sent().then(setSent).catch(() => {}); mailApi.replies().then(setReplies).catch(() => {}); }
  }, [writer]);
  useEffect(() => { load(); }, [load]);

  const items: Item[] = useMemo(() => {
    const inq = (status: 'new' | 'handled') => (inquiries ?? []).filter((r) => r.status === status).map((r): Item => ({
      kind: 'inquiry', id: r.id, who: r.name + (r.company ? ` · ${r.company}` : ''), subject: r.kind === 'partner' ? 'Partnership enquiry' : 'Website message',
      preview: r.message, at: r.created_at, unread: r.status === 'new', data: r }));
    const mail = (list: MailMessage[], out: boolean) => list.map((m): Item => ({
      kind: 'mail', id: m.id, who: out ? `To: ${[...m.to_addresses, ...m.cc_addresses].join(', ')}` : nameOf(m.from_address),
      subject: m.subject, preview: m.body, at: m.created_at, unread: !out && !m.read_at, data: m }));
    const list = folder === 'inbox' ? inq('new') : folder === 'handled' ? inq('handled') : folder === 'replies' ? mail(replies, false) : mail(sent, true);
    const t = q.trim().toLowerCase();
    return t ? list.filter((i) => `${i.who} ${i.subject} ${i.preview}`.toLowerCase().includes(t)) : list;
  }, [folder, inquiries, replies, sent, q]);
  const open = items.find((i) => i.id === openId) ?? null;

  if (!canOpenInbox(me)) return <EmptyState title="Not your inbox">Partner leads go to Operations and Partnerships; contact messages go to the Chairman and Curators.</EmptyState>;
  if (!inquiries) return <Skeleton kind="mail" />;

  const counts = { inbox: inquiries.filter((r) => r.status === 'new').length, replies: replies.filter((r) => !r.read_at).length };
  const folders: { id: Folder; label: string; icon: React.ReactNode; count?: number; show: boolean }[] = [
    { id: 'inbox', label: 'Website messages', icon: <Inbox size={17} />, count: counts.inbox, show: true },
    { id: 'replies', label: 'Replies', icon: <MessageSquareReply size={17} />, count: counts.replies, show: writer },
    { id: 'sent', label: 'Sent', icon: <Send size={17} />, show: writer },
    { id: 'handled', label: 'Handled', icon: <Check size={17} />, show: true },
  ];

  const select = (i: Item) => {
    setDraft(null); setOpenId(i.id);
    if (i.kind === 'mail' && i.unread) void mailApi.markRead(i.id).then(load).catch(() => {});
  };
  const mark = async (r: Inquiry, handled: boolean) => {
    setBusy(true);
    try { await adminApi.markInquiry(r.id, handled); toast('ok', handled ? 'Moved to Handled.' : 'Moved back to Website messages.'); setOpenId(null); load(); }
    catch (e) { toast('bad', 'Couldn’t update.', (e as Error).message); } finally { setBusy(false); }
  };
  const replyTo = (i: Item) => {
    if (i.kind === 'inquiry') {
      const r = i.data;
      setDraft({ to: r.email, subject: r.kind === 'partner' ? `TEDxGUC partnership${r.company ? ` · ${r.company}` : ''}` : 'Your message to TEDxGUC',
        message: `Dear ${r.name.split(' ')[0]},\n\n\n\n---\nYour message:\n${r.message}`, inquiry_id: r.id, from: r.kind === 'partner' ? 'partnerships@tedxguc.org' : undefined });
    } else {
      const m = i.data; const orig = sent.find((s) => s.id === m.reply_to_id);
      setDraft({ to: m.direction === 'in' ? emailOf(m.from_address) : m.to_addresses.join(', '), subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
        from: m.direction === 'out' ? m.from_address : orig?.from_address, message: `\n\n---\n${m.body.slice(0, 2000)}` });
    }
  };
  const showPane = !!draft || !!open;

  return (
    <div className="mail-wrap"><div className={`mail ${showPane ? 'mail--reading' : ''}`}>
      {/* Folders */}
      <aside className="mail__folders" aria-label="Folders">
        {writer && <Button className="mail__new" onClick={() => { setOpenId(null); setDraft({}); }}><PenSquare size={16} aria-hidden="true" />New email</Button>}
        <nav>
          {folders.filter((f) => f.show).map((f) => (
            <button key={f.id} type="button" title={f.label} aria-label={f.count ? `${f.label}, ${f.count} new` : f.label} className={`mail__folder ${folder === f.id ? 'is-on' : ''}`} onClick={() => { setFolder(f.id); setOpenId(null); }}>
              {f.icon}<span>{f.label}</span>{f.count ? <b>{f.count}</b> : null}
            </button>
          ))}
        </nav>
      </aside>

      {/* Message list */}
      <section className="mail__list" aria-label={folders.find((f) => f.id === folder)?.label}>
        <div className="mail__listhead">
          <h1>{folders.find((f) => f.id === folder)?.label}</h1>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search this folder" />
        </div>
        {!items.length ? <p className="mail__empty">{q ? 'Nothing matches.' : folder === 'inbox' ? 'All caught up.' : folder === 'replies' ? 'Replies to your emails land here.' : folder === 'sent' ? 'Emails you send from the portal show here.' : 'Nothing handled yet.'}</p> : (
          <Paged list={items} resetKey={`${folder}|${q}`} compact>{(page) => <ul>
            {page.map((i) => (
              <li key={i.id}>
                <button type="button" className={`mail__item ${openId === i.id ? 'is-open' : ''} ${i.unread ? 'is-unread' : ''}`} onClick={() => select(i)}>
                  <span className="mail__avatar" aria-hidden="true">{initials(i.who.replace(/^To: /, ''))}</span>
                  <span className="mail__meta">
                    <span className="mail__line"><span className="mail__who">{i.who}</span><time dateTime={i.at}>{short(i.at)}</time></span>
                    <span className="mail__subject">{i.subject}</span>
                    <span className="mail__preview">{i.preview.replace(/\s+/g, ' ').slice(0, 140)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>}</Paged>
        )}
      </section>

      {/* Reading pane */}
      <section className="mail__pane" aria-label="Reading pane">
        {draft ? <>
          <button type="button" className="mail__back" onClick={() => setDraft(null)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
          <MailComposer key={JSON.stringify(draft)} draft={draft} onClose={() => setDraft(null)} onSent={load} />
        </> : open ? <>
          <button type="button" className="mail__back" onClick={() => setOpenId(null)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
          <article className="mail__read">
            <h2>{open.subject}</h2>
            <div className="mail__from">
              <span className="mail__avatar mail__avatar--lg" aria-hidden="true">{initials(open.who.replace(/^To: /, ''))}</span>
              <div className="min-w-0">
                {open.kind === 'inquiry' ? <>
                  <p className="font-semibold">{open.data.name}{open.data.company ? <span className="text-ink-2 font-normal"> · {open.data.company}</span> : null}</p>
                  <p className="mail__addr"><a href={`mailto:${open.data.email}`}><Mail size={13} aria-hidden="true" />{open.data.email}</a>{open.data.phone && <a href={`tel:${open.data.phone.replace(/\s+/g, '')}`}><Phone size={13} aria-hidden="true" />{open.data.phone}</a>}</p>
                </> : open.data.direction === 'in' ? <>
                  <p className="font-semibold">{nameOf(open.data.from_address)}</p>
                  <p className="mail__addr">{emailOf(open.data.from_address)}</p>
                </> : <>
                  <p className="font-semibold">From {open.data.from_address}{open.data.sent_by ? <span className="text-ink-2 font-normal"> · sent by {memberName(open.data.sent_by)}</span> : null}</p>
                  <p className="mail__addr">To {[...open.data.to_addresses].join(', ')}{open.data.cc_addresses.length ? ` · Cc ${open.data.cc_addresses.join(', ')}` : ''}{open.data.bcc_addresses.length ? ` · ${open.data.bcc_addresses.length} in Bcc` : ''}</p>
                </>}
              </div>
              <time className="mail__when" dateTime={open.at}>{fmtDateTime(open.at)}</time>
            </div>
            <div className="mail__actions">
              {writer && <Button small variant="secondary" onClick={() => replyTo(open)}><Reply size={15} aria-hidden="true" />Reply</Button>}
              {open.kind === 'inquiry' && (open.data.status === 'new'
                ? <Button small variant="ghost" loading={busy} onClick={() => mark(open.data, true)}><Check size={15} aria-hidden="true" />Mark handled</Button>
                : <Button small variant="ghost" loading={busy} onClick={() => mark(open.data, false)}><RotateCcw size={15} aria-hidden="true" />Move back{open.data.handled_by ? ` · handled by ${memberName(open.data.handled_by)}` : ''}</Button>)}
            </div>
            <div className="mail__body">{(open.kind === 'inquiry' ? open.data.message : open.data.body)}</div>
          </article>
        </> : <div className="mail__nothing"><Mail size={40} aria-hidden="true" /><p>Choose a message to read it.</p></div>}
      </section>
    </div></div>
  );
}
