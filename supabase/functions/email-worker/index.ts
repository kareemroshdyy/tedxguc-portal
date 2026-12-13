// Woken every minute by pg_cron while emails or interview reminders are due.
// Takes no input and returns nothing useful: it only sends what is already due.
import { admin } from '../_shared/clients.ts';
import { sendInterviewReminder, type InterviewReminder } from '../_shared/email.ts';
import { handle, json } from '../_shared/http.ts';
import { wakeQueue } from '../_shared/email-queue.ts';

// Each interview is claimed once in the database, so two runs never remind twice.
async function queueReminders() {
  for (let i = 0; i < 10; i++) {
    const { data, error } = await admin.rpc('claim_interview_reminders');
    if (error) { console.error('claim_interview_reminders', error); return; }
    const due = data as InterviewReminder[];
    for (const r of due) {
      const queued = await sendInterviewReminder(r).catch((e) => { console.error('interview reminder', e); return false; });
      if (!queued) await admin.rpc('release_interview_reminder', { p_slot_id: r.slot_id });
    }
    if (due.length < 25) return;
  }
}

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  await queueReminders();
  wakeQueue();
  return json({ ok: true });
}));
