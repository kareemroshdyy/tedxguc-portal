-- An application only becomes an "interview" once a time is booked, and nobody
-- gets stuck between applying and booking.

-- Someone who applied but never picked a time (closed the page, was blocked by
-- the old limits) can fill in the form again and carry on, instead of being
-- told "already applied" with no way forward. Email, phone and GUC ID must all
-- match, and nothing may be booked yet. The old private link stops working.
create function public.resume_application(
  p_cycle_id uuid, p_email text, p_phone text, p_guc_id text, p_team_choices uuid[]
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_token text := private.new_token();
begin
  select a.* into v_app from public.applications a
    join public.recruitment_cycles c on c.id = a.cycle_id
   where a.cycle_id = p_cycle_id and now() between c.opens_at and c.closes_at
     and a.stage in ('applied', 'screened', 'interview')
     and lower(trim(a.applicant_email)) = lower(trim(p_email))
     and private.application_phone_key(a.applicant_phone) = private.application_phone_key(p_phone)
     and trim(a.answers ->> 'guc_id') = trim(p_guc_id)
     and not exists (select 1 from public.interview_slots s where s.application_id = a.id)
   for update of a;
  if not found then return null; end if;
  if cardinality(p_team_choices) not between 1 and 2
     or not (p_team_choices[1] = any (public.join_open_teams(p_cycle_id)))
     or cardinality(p_team_choices) <> (select count(distinct t.id) from public.teams t
          join public.recruitment_cycles c on c.season_id = t.season_id
          where c.id = p_cycle_id and t.id = any (p_team_choices)) then
    raise exception 'team_not_recruiting';
  end if;
  update public.applications set status_token_hash = private.hash_token(v_token), team_choices = p_team_choices where id = v_app.id;
  return v_token;
end $$;
revoke execute on function public.resume_application(uuid, text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.resume_application(uuid, text, text, text, uuid[]) to service_role;

-- Chairman and Curators: a fresh private link for people who have not picked a
-- time, so the server can email it. Called with the member's own login.
create function public.application_booking_links(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_app record;
  v_token text;
  v_out jsonb := '[]';
begin
  for v_app in
    select a.*, c.name as cycle_name from public.applications a
      join public.recruitment_cycles c on c.id = a.cycle_id
     where a.id = any (p_ids) for update of a
  loop
    if not private.can_decide_application(v_app.team_choices) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    continue when v_app.stage not in ('applied', 'screened', 'interview')
      or exists (select 1 from public.interview_slots s where s.application_id = v_app.id);
    v_token := private.new_token();
    update public.applications set status_token_hash = private.hash_token(v_token) where id = v_app.id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('applicant_name', v_app.applicant_name,
      'applicant_email', v_app.applicant_email, 'cycle_name', v_app.cycle_name, 'stage', 'interview', 'token', v_token));
  end loop;
  return v_out;
end $$;
revoke execute on function public.application_booking_links(uuid[]) from public, anon;
grant execute on function public.application_booking_links(uuid[]) to authenticated;

-- Only the first-choice team's Executives hear about a new application.
do $$
declare
  v_def text := pg_get_functiondef('public.submit_application(uuid,text,text,text,uuid[],jsonb,text)'::regprocedure);
  v_new text := replace(v_def, 'm.team_id = any (p_team_choices)', 'm.team_id = p_team_choices[1]');
begin
  if v_new = v_def then raise exception 'submit_application changed: update this migration'; end if;
  execute v_new;
end $$;
