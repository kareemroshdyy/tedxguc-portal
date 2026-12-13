// Public forms for guests: no login (FR-2.2).
//   Events
//   POST { action: 'register', event_id, name, email, phone?, answers?, consent: true, turnstile_token }
//   POST { action: 'resend',   event_id, email, turnstile_token }
//   POST { action: 'cancel',   status_token }
//   Contact
//   POST { action: 'inquiry',  kind: 'partner'|'contact', name, email, phone?, company?, message, consent: true, turnstile_token }
//   Uploads (CV or payment screenshot): returns a one-time signed upload link
//   POST { action: 'upload_url', kind: 'cv', cycle_id, turnstile_token } | { action: 'upload_url', kind: 'proof', status_token, ext }
//   Recruitment (FR-4)
//   POST { action: 'apply', cycle_id, name, email, phone?, team_ids, answers?, cv_path?, consent: true, turnstile_token }
//   Orientation (before an associates round; any email, GUC ID required)
//   POST { action: 'orientation', day_id, name, guc_id, email, major, team_ids, consent: true, turnstile_token }
//   Portal access: email a 6-digit code to choose a new password
//   POST { action: 'password_reset', email }
//   Call for speakers
//   POST { action: 'speak', call_id, name, email, phone?, organization?, topic, answers: {idea, why, tedx, …}, video_url, consent: true, turnstile_token }
//   Packages (FR-16)
//   POST { action: 'submit_proof', status_token, proof_path?, reference? }
//   POST { action: 'cancel_order', status_token }
//
// Status pages call get_registration_by_token / get_application_by_token /
// get_order_by_token, book_interview_slot and withdraw_application
// directly with the public key: those need only the private token.
import { admin } from '../_shared/clients.ts';
import { clientIp, fromDbError, handle, HttpError, json } from '../_shared/http.ts';
import { verifyTurnstile } from '../_shared/turnstile.ts';
import { registrationErrors, cleanRegistrationAnswers, guestTypeFor } from '../_shared/event-registration.ts';
import {
  sendApplicationNotice, sendInterviewBooked, sendPersonal, sendPlain, sendStatusLink, sendTicket, sendWaitlisted,
} from '../_shared/email.ts';
import { sendNotice } from '../_shared/email.ts';
import { passwordCode } from '../_shared/auth-links.ts';

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Students give a Gmail address: GUC mailboxes are often missed, and the strict
// pattern also catches typos like ":name@…" that would never be delivered.
const gmailRe = /^[a-z0-9][a-z0-9.+_-]*@gmail\.com$/;
const gmailOnly = () => new HttpError(400, 'gmail_only', 'Use your Gmail address, like name@gmail.com, not your GUC email.');

async function limit(key: string, max: number, windowSeconds: number) {
  const { data, error } = await admin.rpc('hit_rate_limit', { p_key: key, p_max: max, p_window_seconds: windowSeconds });
  if (error) throw fromDbError(error);
  if (!data) throw new HttpError(429, 'too_many_requests', 'We’re very busy right now. Please try again in a few minutes.');
}

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function requireConsent(body: Record<string, unknown>) {
  if (body.consent !== true) {
    throw new HttpError(400, 'consent_required', 'Please agree to the privacy notice to continue.');
  }
}

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const ip = clientIp(req);
  // Everyone on campus Wi-Fi can share one address, so this only stops floods.
  // Each form also has its own limit per email below.
  await limit(`ip:${ip}`, 1500, 600);

  switch (body.action) {
    case 'register': {
      requireConsent(body);
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const registrationIssues = registrationErrors(body);
      if (Object.keys(registrationIssues).length) throw new HttpError(400, 'invalid_form', Object.values(registrationIssues)[0]);
      const registrationAnswers = cleanRegistrationAnswers(body.answers as Record<string, string>);
      const email = str(body.email, 254).toLowerCase();
      await limit(`email:${email}`, 20, 600);
      const { data, error } = await admin.rpc('register_for_event', {
        p_event_id: str(body.event_id, 64),
        p_name: str(body.name, 120),
        p_email: email,
        p_phone: str(body.phone, 30) || null,
        p_answers: registrationAnswers,
        p_guest_type: guestTypeFor(registrationAnswers.guest_category),
      });
      if (error) throw fromDbError(error);
      if (data.status === 'registered') await sendTicket(data, data.status_token);
      else await sendWaitlisted(data, data.status_token);
      return json({
        status: data.status,
        ticket_no: data.ticket_no,
        waitlist_position: data.waitlist_position,
        status_token: data.status_token,
      });
    }

    case 'resend': {
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const email = str(body.email, 254).toLowerCase();
      await limit(`resend:${email}`, 3, 3600);
      const { data, error } = await admin.rpc('reissue_status_link', { p_event_id: str(body.event_id, 64), p_email: email });
      if (error) throw fromDbError(error);
      if (data) await sendStatusLink(data, data.status_token);
      // Same answer either way, so nobody can test which emails registered.
      return json({ ok: true, message: 'If this email is registered, we have sent the ticket again.' });
    }

    case 'cancel': {
      const { data, error } = await admin.rpc('cancel_registration', { p_status_token: str(body.status_token, 128) });
      if (error) throw fromDbError(error);
      if (data.promoted) await sendTicket(data.promoted);
      return json({ ok: true });
    }

    case 'inquiry': {
      requireConsent(body);
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const kind = body.kind === 'partner' ? 'partner' : 'contact';
      const row = {
        kind,
        name: str(body.name, 120),
        email: str(body.email, 254).toLowerCase(),
        phone: str(body.phone, 30) || null,
        company: str(body.company, 160) || null,
        message: str(body.message, 4000),
        consent_at: new Date().toISOString(),
      };
      if (!row.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email) || !row.message) {
        throw new HttpError(400, 'invalid_form', 'Please fill in your name, a valid email and a message.');
      }
      await limit(`inquiry:${row.email}`, 3, 3600);
      const { error } = await admin.from('inquiries').insert(row);
      if (error) throw fromDbError(error);
      const inbox = Deno.env.get('INQUIRY_INBOX');
      if (inbox) {
        await sendPlain(inbox, `New ${kind} message from ${row.name}`,
          `${row.name} <${row.email}>${row.company ? ` · ${row.company}` : ''}\n\n${row.message}`, kind === 'partner' ? 'Partnership message' : 'Website message', row.email);
      }
      return json({ ok: true });
    }

    case 'upload_url': {
      let bucket: string;
      let path: string;
      if (body.kind === 'cv') {
        await verifyTurnstile(str(body.turnstile_token, 2048), ip);
        const cycleId = str(body.cycle_id, 64);
        if (!uuidRe.test(cycleId)) throw new HttpError(400, 'invalid_cycle');
        bucket = 'applications';
        path = `cv/${cycleId}/${crypto.randomUUID()}.pdf`;
      } else if (body.kind === 'proof') {
        // Only someone holding an order's private link may upload a proof.
        const { data: order } = await admin.rpc('get_order_by_token', { p_status_token: str(body.status_token, 128) });
        if (!order || !['pending_proof', 'pending_approval'].includes(order.status)) {
          throw new HttpError(404, 'not_found', 'We could not find an order waiting for payment.');
        }
        const ext = ['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(String(body.ext)) ? String(body.ext) : 'jpg';
        bucket = 'payment-proofs';
        path = `proofs/${crypto.randomUUID()}.${ext}`;
      } else {
        throw new HttpError(400, 'unknown_upload');
      }
      await limit(`upload:${ip}`, 300, 3600);
      const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
      if (error) throw new HttpError(500, 'upload_failed', 'Could not prepare the upload. Please try again.');
      // The page uploads with supabase.storage.from(bucket).uploadToSignedUrl(path, token, file).
      return json({ bucket, path, token: data.token });
    }

    case 'apply': {
      requireConsent(body);
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const email = str(body.email, 254).toLowerCase();
      await limit(`apply:${email}`, 20, 600);
      const teamIds = Array.isArray(body.team_ids) ? body.team_ids.map((t) => str(t, 64)).filter((t) => uuidRe.test(t)) : [];
      // Applied earlier but never picked a time: carry on from there (older applications may have a GUC email).
      const resume = async () => {
        const { data: token, error } = await admin.rpc('resume_application', {
          p_cycle_id: str(body.cycle_id, 64), p_email: email, p_phone: str(body.phone, 30),
          p_guc_id: str((body.answers as Record<string, unknown> | undefined)?.guc_id, 20), p_team_choices: teamIds,
        });
        if (error) throw fromDbError(error);
        return token as string | null;
      };
      if (!gmailRe.test(email)) {
        const token = await resume();
        if (token) return json({ ok: true, status_token: token });
        throw gmailOnly();
      }
      const { data, error } = await admin.rpc('submit_application', {
        p_cycle_id: str(body.cycle_id, 64),
        p_name: str(body.name, 120),
        p_email: email,
        p_phone: str(body.phone, 30) || null,
        p_team_choices: teamIds,
        p_answers: typeof body.answers === 'object' && body.answers ? body.answers : {},
        p_cv_path: str(body.cv_path, 200) || null,
      });
      if (error?.message === 'already_applied') {
        const token = await resume();
        if (token) return json({ ok: true, status_token: token });
      }
      if (error) throw fromDbError(error);
      // No email yet: the applicant gets one email, with every detail, once they book a time.
      return json({ ok: true, status_token: data.status_token });
    }

    // The QR join page books right after applying, then emails every detail with a QR.
    case 'book_interview': {
      const token = str(body.status_token, 100);
      if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(400, 'invalid_request', 'Something is missing. Please try again.');
      const slotId = str(body.slot_id, 64);
      if (!uuidRe.test(slotId)) throw new HttpError(400, 'invalid_request', 'Pick a time.');
      const { data: b, error } = await admin.rpc('book_interview_slot', { p_status_token: token, p_slot_id: slotId });
      if (error) throw fromDbError(error);
      const { data: s } = await admin.from('interview_slots').select('starts_at, ends_at, location, team_id, application_id').eq('id', b.slot_id).single();
      const { data: a } = await admin.from('applications').select('applicant_name, applicant_email, applicant_phone, team_choices, answers').eq('id', s?.application_id).single();
      if (s && a) {
        const { data: teams } = await admin.from('teams').select('id, name').in('id', a.team_choices);
        const nameOf = (id: string) => teams?.find((t) => t.id === id)?.name ?? '';
        const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', ...o });
        const when = `${fmt(s.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${fmt(s.starts_at, { hour: '2-digit', minute: '2-digit' })}–${fmt(s.ends_at, { hour: '2-digit', minute: '2-digit' })}`;
        await sendInterviewBooked(a.applicant_email, token, {
          name: a.applicant_name, team: nameOf(s.team_id), second: a.team_choices[1] ? nameOf(a.team_choices[1]) : null, when, location: s.location,
          guc_id: String(a.answers?.guc_id ?? ''), major: String(a.answers?.major ?? ''), phone: a.applicant_phone,
        }).catch((e) => console.error('interview email', e));
      }
      return json({ ok: true, starts_at: b.starts_at, ends_at: b.ends_at, location: b.location });
    }

    case 'password_reset': {
      // Same answer whether or not the email has an account, so nobody can test which emails exist.
      const email = str(body.email, 254).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
      await limit(`reset:${email}`, 4, 3600);
      const { data: id } = await admin.rpc('account_id_for_email', { p_email: email });
      if (id) {
        const c = await passwordCode(email);
        await sendNotice(email, `${c.code} is your TEDxGUC code`, {
          kicker: 'Password reset', title: 'Your code is below.',
          paragraphs: ['Type this code on the sign-in page to choose a new password.'],
          code: c.code,
          after: ["Didn't ask for this? Ignore this email: your password stays the same.", 'The code works once and expires in an hour.'],
        });
      }
      return json({ ok: true });
    }

    case 'speak': {
      // Call for speakers: the application goes into the Talks team's speaker database.
      requireConsent(body);
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const email = str(body.email, 254).toLowerCase();
      await limit(`speak:${email}`, 20, 600);
      const raw = typeof body.answers === 'object' && body.answers ? body.answers as Record<string, unknown> : {};
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw).slice(0, 30)) if (/^[a-z0-9_]{1,40}$/i.test(k)) answers[k] = str(v, 3000);
      const name = str(body.name, 120);
      const { data, error } = await admin.rpc('apply_to_speak', {
        p_call_id: str(body.call_id, 64), p_name: name, p_email: email, p_phone: str(body.phone, 30),
        p_organization: str(body.organization, 160), p_topic: str(body.topic, 200), p_answers: answers, p_video_url: str(body.video_url, 500),
      });
      if (error) throw fromDbError(error);
      await sendNotice(email, 'We got your TEDxGUC speaker application', {
        kicker: 'Call for speakers', title: `Thank you, ${name.split(' ')[0]}.`,
        paragraphs: [`We received your application to speak at TEDxGUC (${data.call_title}). The Talks team reviews every idea and will contact you by email or phone if you're shortlisted.`],
        after: ['You don\'t need to do anything else for now.'],
      }).catch((e) => console.error('speaker email', e));
      return json({ ok: true });
    }

    case 'orientation': {
      requireConsent(body);
      await verifyTurnstile(str(body.turnstile_token, 2048), ip);
      const email = str(body.email, 254).toLowerCase();
      if (!gmailRe.test(email)) throw gmailOnly();
      await limit(`orientation:${email}`, 20, 600);
      const teamIds = Array.isArray(body.team_ids) ? body.team_ids.map((t) => str(t, 64)).filter((t) => uuidRe.test(t)) : [];
      const name = str(body.name, 120);
      const { data, error } = await admin.rpc('sign_up_for_orientation', {
        p_day_id: str(body.day_id, 64), p_name: name, p_guc_id: str(body.guc_id, 20), p_email: email, p_team_ids: teamIds, p_major: str(body.major, 80) || null,
      });
      if (error) throw fromDbError(error);
      const when = new Date(data.starts_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
      await sendPersonal(email, 'Your TEDxGUC Orientation Day', `Hi ${name},

You're signed up for the TEDxGUC Orientation Day on ${when}${data.location ? ' at ' + data.location : ''}.

We'll introduce TEDx, the club and every team, so you can choose where to apply when associates recruitment opens.

See you there,
TEDxGUC`).catch((e) => console.error('orientation email', e));
      return json({ ok: true, ...data });
    }

    // Sign-ups (packages, trips) are member-only now: members call
    // member_sign_up() from the portal. Proof upload and cancel stay here
    // because they work from the order's private link.
    case 'submit_proof': {
      const { data, error } = await admin.rpc('submit_payment_proof', {
        p_status_token: str(body.status_token, 128),
        p_proof_path: str(body.proof_path, 200) || null,
        p_reference: str(body.reference, 100) || null,
      });
      if (error) throw fromDbError(error);
      return json(data);
    }

    case 'cancel_order': {
      const { error } = await admin.rpc('cancel_order', { p_status_token: str(body.status_token, 128) });
      if (error) throw fromDbError(error);
      return json({ ok: true });
    }

    default:
      throw new HttpError(400, 'unknown_action');
  }
}));
