-- Replies to portal emails arrive through Resend (receiving on in.tedxguc.org)
-- and show in the Mail page. A reply is matched to the latest email we sent to
-- that person; it is visible to whoever could see that email. Unmatched mail:
-- the Chairman only.
alter table public.mail_messages
  add column resend_email_id text unique,
  add column reply_to_id uuid references public.mail_messages(id) on delete set null,
  add column read_at timestamptz;
grant update (read_at) on public.mail_messages to authenticated;

create function private.can_see_mail(p_id uuid, p_uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role(p_uid), 'associate') in ('chairman', 'curator') and exists (
    select 1 from public.mail_messages m
      left join public.mail_messages o on o.id = m.reply_to_id
     where m.id = p_id and (
       private.is_chairman(p_uid)
       or (m.direction = 'out' and (m.sent_by = p_uid or exists (select 1 from public.mail_senders s where s.address = m.from_address and (not s.personal or s.owner_id = p_uid))))
       or (m.direction = 'in' and o.id is not null and (o.sent_by = p_uid or exists (select 1 from public.mail_senders s where s.address = o.from_address and (not s.personal or s.owner_id = p_uid))))))
$$;
drop policy "Board reads portal mail" on public.mail_messages;
create policy "Board reads portal mail" on public.mail_messages for select to authenticated using (private.can_see_mail(id));
create policy "Board marks replies read" on public.mail_messages for update to authenticated using (direction = 'in' and private.can_see_mail(id));

-- Called by the mail-inbound function (service role) for each received email.
create function public.record_mail_reply(p_resend_id text, p_from text, p_to text[], p_subject text, p_body text, p_received_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sender text := lower(substring(p_from from '<([^>]+)>')); v_orig uuid;
begin
  v_sender := coalesce(v_sender, lower(trim(p_from)));
  select id into v_orig from public.mail_messages
   where direction = 'out' and v_sender = any (to_addresses || cc_addresses || bcc_addresses)
   order by created_at desc limit 1;
  insert into public.mail_messages (direction, from_address, to_addresses, subject, body, resend_email_id, reply_to_id, created_at)
    values ('in', left(p_from, 300), coalesce(p_to, '{}'), left(coalesce(nullif(trim(p_subject), ''), '(no subject)'), 300), left(coalesce(p_body, ''), 50000),
            p_resend_id, v_orig, coalesce(p_received_at, now()))
    on conflict (resend_email_id) do nothing
    returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.record_mail_reply(text, text, text[], text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_mail_reply(text, text, text[], text, text, timestamptz) to service_role;
