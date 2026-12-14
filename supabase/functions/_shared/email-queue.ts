// Hands queued emails to Resend, at the pace the database allows (claim_emails).
import { admin } from './clients.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ResendResult = { outcome: 'sent' | 'retry' | 'daily_quota' | 'monthly_quota' | 'failed'; error?: string };

export async function postToResend(payload: unknown, id?: string): Promise<ResendResult> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      // The same id twice is sent once, so a retry never becomes a second email.
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json', ...(id ? { 'Idempotency-Key': id } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (res.ok) return { outcome: 'sent' };
    console.error('Email failed', res.status, text);
    const error = `${res.status} ${text}`.slice(0, 500);
    if (text.includes('daily_quota_exceeded')) return { outcome: 'daily_quota', error };
    if (text.includes('monthly_quota_exceeded')) return { outcome: 'monthly_quota', error };
    return { outcome: res.status === 429 || res.status === 409 || res.status >= 500 ? 'retry' : 'failed', error };
  } catch (e) {
    return { outcome: 'retry', error: String(e).slice(0, 500) };
  }
}

// Sends until the queue is empty or time is up; the cron job picks up the rest.
export async function drainQueue(maxMs = 50_000): Promise<number> {
  const stop = Date.now() + maxMs;
  let sent = 0;
  let idle = 0;
  while (Date.now() < stop) {
    const { data, error } = await admin.rpc('claim_emails');
    if (error) { console.error('claim_emails', error); break; }
    const emails = data.emails as { id: string; payload: unknown }[];
    if (!emails.length) {
      // Another function is already sending: check a few more times, then leave it to that one.
      if (!data.waiting || ++idle > 5) break;
      await sleep(400);
      continue;
    }
    idle = 0;
    await Promise.all(emails.map(async (m) => {
      const r = await postToResend(m.payload, m.id);
      if (r.outcome === 'sent') sent++;
      const { error: e } = await admin.rpc('finish_email', { p_id: m.id, p_outcome: r.outcome, p_error: r.error ?? null });
      if (e) console.error('finish_email', e);
    }));
    if (!data.waiting) break;
    await sleep(350);
  }
  return sent;
}

// Keep sending after the response has gone back, so nobody waits on the queue.
let draining: Promise<unknown> | null = null;
export function wakeQueue() {
  const run = () => drainQueue().catch((e) => console.error('drain', e));
  // One more pass if a run is already going: it may have looked just before this email arrived.
  const p = (draining ? draining.then(run) : run()).finally(() => { if (draining === p) draining = null; });
  draining = p;
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p);
}
