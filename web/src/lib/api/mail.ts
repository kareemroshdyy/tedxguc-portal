// Mail from the portal (Chairman, Curators): pick a club address, write, send.
// The server checks who may send from which address.
import { DEMO } from '../env';
import { db } from '../supabase';
import { friendly, toApiError } from './errors';
import { ApiError } from './types';

export type MailSender = { address: string; label: string; personal: boolean };
export type MailMessage = {
  id: string; direction: 'out' | 'in'; from_address: string; to_addresses: string[]; cc_addresses: string[]; bcc_addresses: string[];
  subject: string; body: string; branded: boolean; sent_by: string | null; inquiry_id: string | null; created_at: string;
};
export type MailInput = { from: string; to: string[]; cc: string[]; bcc: string[]; subject: string; message: string; branded: boolean; inquiry_id?: string | null };

export interface MailApi {
  senders(): Promise<MailSender[]>;
  sent(): Promise<MailMessage[]>;
  send(input: MailInput): Promise<void>;
}

async function run<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw toApiError(error);
  return data as T;
}

const live: MailApi = {
  async senders() { return run(db().from('mail_senders').select('address, label, personal').order('personal').order('address')); },
  async sent() { return run(db().from('mail_messages').select('*').order('created_at', { ascending: false }).limit(200)); },
  async send(input) {
    const { error } = await db().functions.invoke('staff-actions', { body: { action: 'send_mail', ...input } });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      if (payload?.error) throw new ApiError(payload.error, payload.message ?? friendly(payload.error));
      throw toApiError(error);
    }
  },
};

// ---------------------------------------------------------------- demo
let mem: MailMessage[] = [];
const demo: MailApi = {
  async senders() {
    return [{ address: 'noreply@tedxguc.org', label: 'TEDxGUC', personal: false }, { address: 'tickets@tedxguc.org', label: 'TEDxGUC Tickets', personal: false },
      { address: 'partnerships@tedxguc.org', label: 'TEDxGUC Partnerships', personal: false }, { address: 'nour.hassan@tedxguc.org', label: 'Nour Hassan · TEDxGUC', personal: true }];
  },
  async sent() { return mem; },
  async send(input) {
    const all = [...input.to, ...input.cc, ...input.bcc];
    if (!input.to.length || all.length > 50 || !all.every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) throw new ApiError('invalid_recipients', 'Check the email addresses: at least one To, up to 50 in all.');
    if (!input.subject.trim() || !input.message.trim()) throw new ApiError('missing_fields', 'Write a subject and a message.');
    mem = [{ id: `m-${Date.now()}`, direction: 'out', from_address: input.from, to_addresses: input.to, cc_addresses: input.cc, bcc_addresses: input.bcc, subject: input.subject, body: input.message, branded: input.branded, sent_by: null, inquiry_id: input.inquiry_id ?? null, created_at: new Date().toISOString() }, ...mem];
  },
};

export const mailApi: MailApi = DEMO ? demo : live;
