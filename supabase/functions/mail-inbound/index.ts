// Resend calls this when an email arrives on in.tedxguc.org (replies to mail
// sent from the portal). It checks Resend's signature, fetches the email and
// stores it for the Mail page. Off until RESEND_WEBHOOK_SECRET is set.
import { admin } from '../_shared/clients.ts';

const enc = new TextEncoder();
const b64 = (u: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(u)));

// Svix-style signature: HMAC-SHA256 of "id.timestamp.body" with the secret after "whsec_".
async function verified(req: Request, body: string, secret: string) {
  const id = req.headers.get('svix-id'), ts = req.headers.get('svix-timestamp'), sig = req.headers.get('svix-signature');
  if (!id || !ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const raw = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = b64(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${ts}.${body}`)));
  return sig.split(' ').some((part) => part.split(',')[1] === expected);
}

const strip = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

Deno.serve(async (req) => {
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  if (req.method !== 'POST' || !secret) return new Response('not found', { status: 404 });
  const body = await req.text();
  if (!(await verified(req, body, secret))) return new Response('bad signature', { status: 401 });
  const event = JSON.parse(body) as { type: string; data: { email_id: string } };
  if (event.type !== 'email.received') return new Response('ignored');
  const res = await fetch(`https://api.resend.com/emails/receiving/${event.data.email_id}`, { headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}` } });
  if (!res.ok) { console.error('fetch received email', res.status, await res.text()); return new Response('retry', { status: 502 }); }
  const m = await res.json() as { id: string; from: string; to: string[]; subject: string; text?: string | null; html?: string | null; created_at?: string };
  const { error } = await admin.rpc('record_mail_reply', {
    p_resend_id: m.id, p_from: m.from, p_to: m.to ?? [], p_subject: m.subject ?? '', p_body: m.text?.trim() || strip(m.html ?? ''), p_received_at: m.created_at ?? null,
  });
  if (error) { console.error('record_mail_reply', error); return new Response('retry', { status: 500 }); }
  return new Response('ok');
});
