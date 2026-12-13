-- Interview reminders, 12 hours before each interview, with the current place.
alter table public.interview_slots
  add column place_changed_at timestamptz,  -- last real change of place
  add column reminded_for text;             -- who and when the reminder was for; a new time gets a new one

-- A real change of place (not just spacing or capitals) is told in the
-- reminder, and sends a new one to anybody already reminded.
create function private.interview_place_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if regexp_replace(lower(coalesce(new.location, '')), '[^[:alnum:]]', '', 'g')
     <> regexp_replace(lower(coalesce(old.location, '')), '[^[:alnum:]]', '', 'g') then
    new.place_changed_at := now();
    new.reminded_for := null;
  end if;
  return new;
end $$;
create trigger interview_place_changed before update of location on public.interview_slots
  for each row execute function private.interview_place_changed();

-- Someone who books less than 12 hours ahead has just had the booking email, so
-- they are skipped, unless the place changed after they booked.
create function private.interview_reminder_due(s public.interview_slots) returns boolean
language sql stable set search_path = '' as $$
  select s.application_id is not null
    and s.starts_at > now() and s.starts_at <= now() + interval '12 hours'
    and s.reminded_for is distinct from s.application_id::text || '@' || extract(epoch from s.starts_at)::bigint
    and (s.booked_at is null or s.booked_at <= s.starts_at - interval '12 hours' or s.place_changed_at > s.booked_at)
$$;

create function public.claim_interview_reminders() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  with due as (
    select s.id from public.interview_slots s join public.applications a on a.id = s.application_id and a.stage = 'interview'
     where private.interview_reminder_due(s) order by s.starts_at limit 25 for update of s skip locked
  ), marked as (
    update public.interview_slots s set reminded_for = s.application_id::text || '@' || extract(epoch from s.starts_at)::bigint
      from due where s.id = due.id returning s.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('slot_id', m.id, 'name', a.applicant_name, 'email', a.applicant_email, 'team', t.name,
    'starts_at', m.starts_at, 'ends_at', m.ends_at, 'location', m.location,
    'place_changed', coalesce(m.place_changed_at > m.booked_at, false)) order by m.starts_at), '[]'::jsonb) into v_out
  from marked m join public.applications a on a.id = m.application_id join public.teams t on t.id = m.team_id;
  return v_out;
end $$;

-- The email could not be queued: try again next minute.
create function public.release_interview_reminder(p_slot_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.interview_slots set reminded_for = null where id = p_slot_id;
$$;

create function public.interview_reminders_waiting() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.interview_slots s join public.applications a on a.id = s.application_id and a.stage = 'interview'
    where private.interview_reminder_due(s));
$$;

revoke execute on function public.claim_interview_reminders(), public.release_interview_reminder(uuid), public.interview_reminders_waiting() from public, anon, authenticated;
grant execute on function public.claim_interview_reminders(), public.release_interview_reminder(uuid), public.interview_reminders_waiting() to service_role;
revoke execute on function private.interview_reminder_due(public.interview_slots), private.interview_place_changed() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_net') and exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('interview-reminders', '* * * * *', $job$
      select net.http_post(url := 'https://qqgnvrjqrxafskkwxsvc.supabase.co/functions/v1/email-worker', body := '{}'::jsonb)
       where public.interview_reminders_waiting()
    $job$);
  end if;
end $$;
