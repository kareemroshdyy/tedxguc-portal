// Email through Resend (FR-2.2, FR-4.6, FR-5.3, FR-16). Without
// RESEND_API_KEY the email is printed to the function log instead, for
// local development.
import QRCode from 'npm:qrcode@1.5.4';
import { initWasm, Resvg } from 'npm:@resvg/resvg-wasm@2.6.2';
import { ticketSvg } from './ticket-svg.ts';
import { ticketTier } from './event-registration.ts';
import { admin } from './clients.ts';
import { postToResend, wakeQueue } from './email-queue.ts';
import {
  applicationEmail, layout, noticeEmail, orderConfirmedEmail, orderPlacedEmail, orderRejectedEmail,
  statusLinkEmail, ticketEmail, waitlistEmail,
  type ApplicationNotice, type OrderDetails, type TicketDetails,
} from './templates.ts';

// Tickets come from EMAIL_FROM (tickets@…); everything else from no-reply@ on the same domain.
const ticketsFrom = Deno.env.get('EMAIL_FROM') ?? 'TEDxGUC <tickets@example.com>';
const noReplyFrom = ticketsFrom.replace(/<[^@>]+@/, '<noreply@');
type SendOpts = { tickets?: boolean; replyTo?: string; bcc?: string[]; cc?: string[]; from?: string; priority?: number; expiresInMinutes?: number };
const siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:3000';

type Attachment = { filename: string; content: string; content_id?: string };

async function send(to: string, subject: string, html: string, text: string, attachments: Attachment[] = [], opts: SendOpts = {}): Promise<boolean> {
  const from = opts.from ?? (opts.tickets ? ticketsFrom : noReplyFrom);
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    console.log(`[email not sent: no RESEND_API_KEY] to=${to} bcc=${opts.bcc?.length ?? 0} subject=${subject}\n${text}`);
    return true;
  }
  const payload = { from, to, subject, html, text, attachments, ...(opts.replyTo ? { reply_to: opts.replyTo } : {}), ...(opts.bcc?.length ? { bcc: opts.bcc } : {}), ...(opts.cc?.length ? { cc: opts.cc } : {}) };
  // Into the queue, which sends within Resend's limits (see email-queue.ts).
  const { error } = await admin.from('email_queue').insert({
    payload, priority: opts.priority ?? 1,
    expires_at: opts.expiresInMinutes ? new Date(Date.now() + opts.expiresInMinutes * 60_000).toISOString() : null,
  });
  if (error) {
    console.error('Could not queue the email, sending it directly', error);
    return (await postToResend(payload)).outcome === 'sent';
  }
  wakeQueue();
  return true;
}

export const statusUrl = (token: string) => `${siteUrl}/tickets?t=${token}`;
export const applicationUrl = (token: string) => `${siteUrl}/join/status?t=${token}`;
export const orderUrl = (token: string) => `${siteUrl}/orders?t=${token}`;

async function qrAttachment(code: string, filename = 'ticket-qr.png'): Promise<Attachment> {
  const dataUrl: string = await QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 2, width: 480 });
  return { filename, content: dataUrl.split(',')[1], content_id: 'ticket-qr' };
}

// ---------------------------------------------------------------------
// The ticket as an image: the site's "Your place around the dot" design,
// drawn as SVG and rasterised with resvg. Fonts and logos come from the site.
// ---------------------------------------------------------------------
let artReady: Promise<{ fonts: Uint8Array[]; logos: Record<'white' | 'black', string> }> | null = null;
function artAssets() {
  artReady ??= (async () => {
    await initWasm(fetch('https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm'));
    const get = async (p: string) => { const r = await fetch(`${siteUrl}${p}`); if (!r.ok) throw new Error(`asset ${p}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
    const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    const [f5, f6, f8, lw, lb] = await Promise.all([get('/brand/fonts/archivo-500.ttf'), get('/brand/fonts/archivo-600.ttf'), get('/brand/fonts/archivo-800.ttf'), get('/brand/tedxguc-lockup-white.png'), get('/brand/tedxguc-lockup-black.png')]);
    return { fonts: [f5, f6, f8], logos: { white: `data:image/png;base64,${b64(lw)}`, black: `data:image/png;base64,${b64(lb)}` } };
  })().catch((e) => { artReady = null; throw e; });
  return artReady;
}
const cairo = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', ...o }).format(new Date(iso));

async function ticketImage(t: TicketDetails, code: string): Promise<Attachment> {
  const { fonts, logos } = await artAssets();
  const q = QRCode.create(code, { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  const qr = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => !!q.modules.get(r, c)));
  const vip = ticketTier(t.guest_type) === 'VIP';
  const { svg } = ticketSvg({
    eventTitle: t.event_title, eventKind: 'TEDxGUC', guestName: t.guest_name, vip,
    date: cairo(t.starts_at, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''),
    doors: cairo(t.starts_at, { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase(),
    venue: t.venue, ticketNo: t.ticket_no ?? '', qr, logoDataUrl: vip ? logos.white : logos.black,
  });
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 760 }, font: { fontBuffers: fonts, defaultFontFamily: 'Archivo', loadSystemFonts: false } }).render().asPng();
  return { filename: `ticket-${t.ticket_no ?? 'tedxguc'}.png`, content: b64png(png), content_id: 'ticket-art' };
}
function b64png(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }

// The ticket image when it can be drawn, else the plain QR (the email always goes out).
async function ticketAttachments(t: TicketDetails, code: string): Promise<{ art: boolean; files: Attachment[] }> {
  try { return { art: true, files: [await ticketImage(t, code)] }; }
  catch (e) { console.error('Ticket image failed, sending the plain QR', e); return { art: false, files: [await qrAttachment(code)] }; }
}

// Interview booked from the QR join page: every detail, plus a QR the board
// scans: it opens the applicant's interview page on the site.
export async function sendInterviewBooked(to: string, token: string, d: { name: string; team: string; second: string | null; when: string; location: string | null; guc_id: string; major: string; phone: string | null }) {
  const qrText = applicationUrl(token);
  const details: [string, string][] = [['Team', d.team], ['Second preference', d.second ?? 'None'], ['Interview', d.when], ...(d.location ? [['Place', d.location] as [string, string]] : []),
    ['Name', d.name], ['GUC ID', d.guc_id], ['Major', d.major], ['Email', to], ...(d.phone ? [['Phone', d.phone] as [string, string]] : [])];
  const mail = layout({ kicker: 'TEDxGUC recruitment', title: `You're in, ${d.name.split(' ')[0]}`, preheader: `Your ${d.team} interview: ${d.when}`,
    intro: [`Your interview with ${d.team} is booked. Show this QR code when you arrive.`], details, button: { label: 'View or change your interview', url: applicationUrl(token) },
    qr: { cid: 'ticket-qr', alt: `Interview QR for ${d.name}`, caption: 'Show this at your interview. Tip: screenshot it.' } });
  await send(to, `Your TEDxGUC interview: ${d.team}, ${d.when}`, mail.html, mail.text, [await qrAttachment(qrText, 'interview-qr.png')]);
}

// 12 hours before the interview (email-worker). The applicant's private link is
// only stored as a hash, so this points to the QR in their booking email.
export type InterviewReminder = { slot_id: string; name: string; email: string; team: string; starts_at: string; ends_at: string; location: string | null; place_changed: boolean };
export async function sendInterviewReminder(r: InterviewReminder): Promise<boolean> {
  const time = (iso: string) => cairo(iso, { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  const day = cairo(r.starts_at, { weekday: 'long', day: 'numeric', month: 'long' });
  const moved = r.place_changed && !!r.location;
  const mail = layout({
    kicker: 'TEDxGUC recruitment', title: moved ? 'Your interview has a new place' : 'Your interview is coming up',
    preheader: `${day}, ${time(r.starts_at)}${r.location ? ` · ${r.location}` : ''}`, greeting: `Hi ${r.name.trim().split(' ')[0]},`,
    intro: [...(moved ? [`The place has changed. Your interview is now at ${r.location}. Please ignore the place in your first email.`] : []),
      `This is a reminder of your interview with ${r.team}. Your day and time are below.`],
    details: [['Team', r.team], ['Day', day], ['Time', `${time(r.starts_at)} – ${time(r.ends_at)}`], ...(r.location ? [[moved ? 'New place' : 'Place', r.location] as [string, string]] : [])],
    after: ['Please arrive 5 minutes early and show the QR code from your booking email.'],
  });
  return await send(r.email, moved ? `New place for your TEDxGUC interview: ${day}, ${time(r.starts_at)}` : `Reminder: your TEDxGUC interview, ${day}, ${time(r.starts_at)}`,
    mail.html, mail.text, [], { priority: 0, expiresInMinutes: Math.max(1, (Date.parse(r.starts_at) - Date.now()) / 60_000) });
}

// Event tickets
export async function sendTicket(t: TicketDetails & { ticket_code: string }, token?: string) {
  const { art, files } = await ticketAttachments(t, t.ticket_code);
  const mail = ticketEmail(t, token ? statusUrl(token) : undefined, art);
  await send(t.guest_email, mail.subject, mail.html, mail.text, files, { tickets: true });
}

export async function sendWaitlisted(t: TicketDetails & { waitlist_position: number }, token: string) {
  const mail = waitlistEmail(t, statusUrl(token));
  await send(t.guest_email, mail.subject, mail.html, mail.text, [], { tickets: true });
}

export async function sendStatusLink(t: TicketDetails & { ticket_code?: string | null; status: string }, token: string) {
  const withTicket = t.status === 'registered' && !!t.ticket_code;
  const { art, files } = withTicket ? await ticketAttachments(t, t.ticket_code!) : { art: false, files: [] };
  const mail = statusLinkEmail(t, statusUrl(token), art);
  await send(t.guest_email, mail.subject, mail.html, mail.text, files, { tickets: true });
}

// Recruitment
export async function sendApplicationNotice(a: ApplicationNotice, token?: string) {
  const mail = applicationEmail(a, token ? applicationUrl(token) : undefined);
  await send(a.applicant_email, mail.subject, mail.html, mail.text);
}

// Package orders
export async function sendOrderPlaced(o: OrderDetails, token: string) {
  const mail = orderPlacedEmail(o, orderUrl(token));
  await send(o.buyer_email, mail.subject, mail.html, mail.text);
}

export async function sendOrderConfirmed(o: OrderDetails & { pickup_code: string }) {
  const mail = orderConfirmedEmail(o);
  await send(o.buyer_email, mail.subject, mail.html, mail.text, [await qrAttachment(o.pickup_code, 'pickup-qr.png')]);
}

export async function sendOrderRejected(o: OrderDetails) {
  const mail = orderRejectedEmail(o);
  await send(o.buyer_email, mail.subject, mail.html, mail.text);
}

// Short notices (invites, orientation, contact messages) in the branded layout.
// Paragraphs are separated by blank lines; a paragraph ending in a link becomes
// the red button, so the wording at the call sites stays plain text.
export function plainToNotice(subject: string, text: string, kicker = 'TEDxGUC') {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  let button: { label: string; url: string } | undefined;
  const linkAt = paragraphs.findIndex((p) => /https?:\/\/\S+\s*$/.test(p));
  if (linkAt >= 0) {
    const m = paragraphs[linkAt].match(/^([\s\S]*?)(https?:\/\/\S+)\s*$/)!;
    const lead = m[1].replace(/[:\s]+$/, '').trim();
    button = { label: /portal|log in|login|set up/i.test(lead + ' ' + m[2]) ? 'Open the portal' : 'Open link', url: m[2] };
    if (lead.length > 30) paragraphs[linkAt] = lead + '.'; else paragraphs.splice(linkAt, 1);
  }
  return noticeEmail({ kicker, title: subject, paragraphs: paragraphs.map((p) => p.replace(/\n/g, ' ')), button });
}

export async function sendPlain(to: string, subject: string, text: string, kicker = 'TEDxGUC', replyTo?: string) {
  const mail = plainToNotice(subject, text, kicker);
  await send(to, subject, mail.html, mail.text, [], { replyTo });
}

// Orientation reminder: one shared email (the same branded layout as the
// interview email), sent To the organiser with the students in Bcc, in
// batches of 49 (Resend's 50-recipient cap).
// Returns how many students were in batches that were queued.
export async function sendOrientationReminderBcc(organiser: string, students: string[], d: { when: string; location: string; note: string }) {
  const mail = layout({ kicker: 'TEDxGUC Orientation Day', title: 'We’re waiting for you!', preheader: `${d.when} · ${d.location}`,
    intro: ['Your TEDxGUC Orientation Day is coming up. Here is when and where.', ...(d.note ? [d.note] : [])],
    details: [['When', d.when], ['Where', d.location]] });
  let sent = 0;
  for (let i = 0; i < students.length; i += 49) {
    const batch = students.slice(i, i + 49);
    if (await send(organiser, 'We’re waiting for you: TEDxGUC Orientation Day', mail.html, mail.text, [], { bcc: batch, priority: 5 })) sent += batch.length;
  }
  return sent;
}

// The rejection email's wording, used by the send and by its preview.
export function rejectionEmail() {
  return layout({ kicker: 'Your application', title: 'Thank You For Applying!', preheader: 'An update on your TEDxGUC application',
    greeting: 'Dear Applicant,',
    intro: ['Thank you for the genuine time and effort you put into applying for TEDxGUC. After careful consideration and a very tough selection process, we regret to let you know that we won’t be moving forward with your application for this year.',
      'Thank you again for wanting to be part of what we’re building. You’re always part of the TEDxGUC community, and we’d love to welcome you at our upcoming events this year. Wishing you all the best!'],
    after: ['Best,', 'TEDxGUC’27'] });
}
// Rejection: one shared email, the sender in To and the applicants in Bcc
// (they never see each other), batches of 49 for Resend's 50-recipient cap.
export async function sendRejectionBcc(sender: string, applicants: string[], cycleName: string) {
  void cycleName;
  const mail = rejectionEmail();
  let queued = 0;
  for (let i = 0; i < applicants.length; i += 49) {
    const batch = applicants.slice(i, i + 49);
    if (await send(sender, 'Your TEDxGUC application', mail.html, mail.text, [], { bcc: batch, priority: 5 })) queued += batch.length;
  }
  return queued;
}

// A personal-looking email: plain paragraphs, no logo, images, colours or buttons.
// Gmail tends to file designed emails under Promotions; this one reads like a normal message.
export async function sendPersonal(to: string, subject: string, text: string, replyTo?: string) {
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = text.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('');
  await send(to, subject, `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">${html}</div>`, text, [], { replyTo });
}

// A short notice with an explicit button (account emails: invites, password links).
export async function sendNotice(to: string, subject: string, n: { kicker: string; title: string; paragraphs: string[]; code?: string; button?: { label: string; url: string }; after?: string[] }) {
  const mail = layout({ kicker: n.kicker, title: n.title, intro: n.paragraphs, code: n.code, button: n.button, after: n.after });
  await send(to, subject, mail.html, mail.text, [], n.code ? { priority: 0, expiresInMinutes: 60 } : {});
}

// Paperwork: a board member writes an email from the portal.
// It comes from no-reply@ and replies go to the member who sent it.
export async function sendBoardEmail(to: string[], cc: string[], replyTo: string, p: { subject: string; sender: string; message: string }) {
  const paragraphs = p.message.split(/\n{2,}/).map((x) => x.replace(/\n/g, ' ').trim()).filter(Boolean);
  const mail = layout({ kicker: 'TEDxGUC', title: p.subject, intro: paragraphs, after: [`Sent by ${p.sender} from TEDxGUC. Reply to this email to reach them.`] });
  for (const addr of [...to, ...cc]) await send(addr, p.subject, mail.html, mail.text, [], { replyTo });
}

// Written in the portal Mail page by the Chairman or a Curator, from one of the
// club's addresses. Plain reads like a normal email; branded uses the club design.
export async function sendPortalMail(m: { from: string; label: string; to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; branded: boolean; signature: string[] }) {
  const paragraphs = m.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const text = [...paragraphs, '', ...m.signature].join('\n\n').replace(/\n\n\n\n/, '\n\n');
  const html = m.branded
    ? layout({ kicker: 'TEDxGUC', title: m.subject, intro: paragraphs.map((p) => p.replace(/\n/g, ' ')), after: m.signature }).html
    : `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">${paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}<p style="color:#555">${m.signature.map(esc).join('<br>')}</p></div>`;
  return send(m.to[0], m.subject, html, m.branded ? layout({ kicker: 'TEDxGUC', title: m.subject, intro: paragraphs, after: m.signature }).text : text, [],
    { from: `${m.label} <${m.from}>`, replyTo: Deno.env.get('MAIL_REPLY_TO') || m.from, cc: [...m.to.slice(1), ...m.cc], bcc: m.bcc, priority: 1 });
}
