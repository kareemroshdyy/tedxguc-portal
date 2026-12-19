-- Mail from the portal: the Chairman and Curators write emails and answer
-- website messages, choosing which @tedxguc.org address they come from.
-- Shared addresses are open to all of them; a personal address only to its owner.
create table public.mail_senders (
  address text primary key check (address ~ '^[a-z0-9._-]+@tedxguc\.org$'),
  label text not null,
  owner_id uuid references public.users(id) on delete set null,  -- null = shared
  personal boolean not null default false
);
alter table public.mail_senders enable row level security;
revoke all on public.mail_senders from anon, authenticated;
grant select on public.mail_senders to authenticated;

create function private.can_send_from(p_address text, p_uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role(p_uid), 'associate') in ('chairman', 'curator')
    and exists (select 1 from public.mail_senders s where s.address = lower(p_address)
                and (not s.personal or s.owner_id = p_uid))
$$;
create policy "Senders I may use" on public.mail_senders for select to authenticated using (private.can_send_from(address));

insert into public.mail_senders (address, label, personal, owner_id) values
  ('noreply@tedxguc.org', 'TEDxGUC', false, null),
  ('tickets@tedxguc.org', 'TEDxGUC Tickets', false, null),
  ('partnerships@tedxguc.org', 'TEDxGUC Partnerships', false, null),
  ('kareem.roshdy@tedxguc.org', 'Kareem Roshdy · TEDxGUC', true, (select id from public.users where email = 'kareemmroshdy@gmail.com')),
  ('hamza.elkhobby@tedxguc.org', 'Hamza Elkhobby · TEDxGUC', true, (select id from public.users where email = 'hamza.elkhobby.123@gmail.com'));

create table public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  direction text not null default 'out' check (direction in ('out', 'in')),
  from_address text not null,
  to_addresses text[] not null default '{}',
  cc_addresses text[] not null default '{}',
  bcc_addresses text[] not null default '{}',
  subject text not null,
  body text not null,
  branded boolean not null default false,
  sent_by uuid references public.users(id) on delete set null,
  inquiry_id uuid references public.inquiries(id) on delete set null,
  created_at timestamptz not null default now()
);
create index mail_messages_recent on public.mail_messages (created_at desc);
alter table public.mail_messages enable row level security;
revoke all on public.mail_messages from anon, authenticated;
grant select on public.mail_messages to authenticated;
-- Shared addresses: every Chairman and Curator. Personal ones: the owner (and the Chairman).
create policy "Board reads portal mail" on public.mail_messages for select to authenticated using (
  coalesce(private.my_role(), 'associate') in ('chairman', 'curator') and (
    private.is_chairman() or sent_by = auth.uid()
    or exists (select 1 from public.mail_senders s where s.address = from_address and (not s.personal or s.owner_id = auth.uid()))));

-- Checks and records an email before the server sends it. Answering a website
-- message marks it handled.
create function public.record_portal_mail(p_from text, p_to text[], p_cc text[], p_bcc text[], p_subject text, p_body text, p_branded boolean, p_inquiry_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_all text[] := coalesce(p_to, '{}') || coalesce(p_cc, '{}') || coalesce(p_bcc, '{}');
begin
  if not private.can_send_from(p_from) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if cardinality(coalesce(p_to, '{}')) = 0 or cardinality(v_all) > 50
     or exists (select 1 from unnest(v_all) e where e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'invalid_recipients'; end if;
  if length(trim(coalesce(p_subject, ''))) = 0 or length(p_subject) > 200 or length(trim(coalesce(p_body, ''))) = 0 or length(p_body) > 20000 then
    raise exception 'missing_fields';
  end if;
  if p_inquiry_id is not null then
    if not exists (select 1 from public.inquiries i where i.id = p_inquiry_id and (
        (i.kind = 'partner' and (private.leads_kind('operations') or private.in_team_kind('partnerships')))
        or (i.kind = 'contact' and private.my_role() in ('chairman', 'curator')))) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    update public.inquiries set status = 'handled', handled_by = auth.uid() where id = p_inquiry_id;
  end if;
  insert into public.mail_messages (from_address, to_addresses, cc_addresses, bcc_addresses, subject, body, branded, sent_by, inquiry_id)
    values (lower(p_from), p_to, coalesce(p_cc, '{}'), coalesce(p_bcc, '{}'), trim(p_subject), p_body, coalesce(p_branded, false), auth.uid(), p_inquiry_id)
    returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.record_portal_mail(text, text[], text[], text[], text, text, boolean, uuid) from public, anon;
grant execute on function public.record_portal_mail(text, text[], text[], text[], text, text, boolean, uuid) to authenticated;
