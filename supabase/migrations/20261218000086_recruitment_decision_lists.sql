-- Interview decisions as three lists: Accepted, Rejected and Reallocation.
-- An executive's decision changes nothing for the applicant: it only places
-- them on a list. The Chairman or a Curator then makes the accepted people
-- members, and sends one rejection email (Bcc) to the rejected ones.
alter table public.applications
  add column decision text check (decision in ('accept', 'reject', 'reallocate')),
  add column decision_team_id uuid references public.teams(id),
  add column decision_note text not null default '',
  add column decision_by uuid references public.users(id),
  add column decision_at timestamptz,
  add check (decision is null or decision = 'reject' or decision_team_id is not null);
grant select (decision, decision_team_id, decision_note, decision_by, decision_at, rejection_notified_at) on public.applications to authenticated;

-- The team an applicant was accepted or reallocated into can read them too.
create or replace function private.can_review_application_id(p_app uuid, p_uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.applications a where a.id = p_app and (
    private.can_review_application(a.team_choices, p_uid)
    or (a.decision_team_id is not null and private.can_manage_team(a.decision_team_id, p_uid))
    or exists(select 1 from public.application_referrals r where r.application_id = a.id and private.can_manage_team(r.to_team_id, p_uid))))
$$;

-- The final step may put someone into the team they were accepted for, even
-- when it was not one of their own choices (a reallocation).
create or replace function private.can_accept_application_into(p_app uuid, p_team uuid, p_uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.applications a join public.recruitment_cycles c on c.id = a.cycle_id
    join public.teams t on t.id = p_team and t.season_id = c.season_id
    where a.id = p_app and c.season_id = private.active_season_id()
      and a.stage not in ('accepted', 'withdrawn') and private.can_manage_team(p_team, p_uid)
      and (p_team = any(a.team_choices) or p_team = a.decision_team_id or exists(select 1 from public.application_referrals r
        where r.application_id = a.id and r.to_team_id = p_team and r.status = 'pending')))
$$;

-- accept: into a team you run. reject. reallocate: to the team you see them in.
-- Anyone on the board may accept a reallocated applicant into their own team.
create function public.set_application_decision(p_application_id uuid, p_decision text, p_team_id uuid default null, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare v_app public.applications; v_team public.teams;
begin
  if coalesce(private.my_role(), 'associate') not in ('chairman', 'curator', 'executive') then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id for update;
  if not found then raise exception 'not_found'; end if;
  if v_app.stage not in ('applied', 'screened', 'interview') then raise exception 'application_closed'; end if;
  if not exists (select 1 from public.recruitment_cycles c where c.id = v_app.cycle_id and c.season_id = private.active_season_id()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'decision_note_too_long'; end if;
  if p_decision is not null and p_decision <> 'reject' then
    select * into v_team from public.teams where id = p_team_id and season_id = private.active_season_id();
    if not found then raise exception 'pick_a_team'; end if;
  end if;

  if p_decision = 'accept' then
    if not private.can_manage_team(p_team_id)
       or not (private.can_review_application_id(v_app.id) or v_app.decision = 'reallocate') then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  elsif p_decision in ('reject', 'reallocate') or p_decision is null then
    if not private.can_review_application_id(v_app.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  else
    raise exception 'invalid_decision';
  end if;

  update public.applications set decision = p_decision,
    decision_team_id = case when p_decision in ('accept', 'reallocate') then p_team_id end,
    decision_note = trim(coalesce(p_note, '')),
    decision_by = case when p_decision is null then null else auth.uid() end,
    decision_at = case when p_decision is null then null else now() end
   where id = v_app.id;

  if p_decision = 'reallocate' then
    perform private.notify(array(select m.user_id from public.memberships m
      where m.season_id = v_team.season_id and m.status = 'active' and m.user_id <> auth.uid() and (
        (m.role = 'executive' and m.team_id = v_team.id) or (m.role = 'curator' and m.division_id = v_team.division_id))),
      'application_referred', 'Reallocated to your team: ' || v_app.applicant_name, null, '/portal/recruitment');
  end if;
end $$;

-- The Reallocation list: every board member sees all of it.
create function public.reallocation_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(private.my_role(), 'associate') not in ('chairman', 'curator', 'executive') then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'cycle_id', a.cycle_id, 'applicant_name', a.applicant_name, 'applicant_email', a.applicant_email,
      'applicant_phone', a.applicant_phone, 'team_choices', a.team_choices, 'answers', jsonb_build_object('guc_id', a.answers ->> 'guc_id', 'major', a.answers ->> 'major'),
      'decision_team_id', a.decision_team_id, 'decision_note', a.decision_note,
      'decision_by_name', u.name, 'decision_at', a.decision_at) order by a.decision_at desc)
    from public.applications a
    join public.recruitment_cycles c on c.id = a.cycle_id and c.season_id = private.active_season_id()
    left join public.users u on u.id = a.decision_by
    where a.decision = 'reallocate' and a.stage in ('applied', 'screened', 'interview')), '[]'::jsonb);
end $$;

-- Chairman and Curators: mark rejected and return who to email. Reallocated
-- people left over can be rejected the same way. Curators only for their division.
create function public.reject_for_email(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_app record; v_out jsonb := '[]';
begin
  if coalesce(private.my_role(), 'associate') not in ('chairman', 'curator') then raise exception 'not_allowed' using errcode = '42501'; end if;
  for v_app in
    select a.*, c.name as cycle_name from public.applications a join public.recruitment_cycles c on c.id = a.cycle_id
     where a.id = any (p_ids) and (a.decision in ('reject', 'reallocate') or a.stage = 'rejected') and a.rejection_notified_at is null
       and a.stage in ('applied', 'screened', 'interview', 'rejected')
     for update of a
  loop
    continue when not private.can_decide_application(v_app.team_choices || coalesce(v_app.decision_team_id, v_app.team_choices[1]));
    update public.applications set stage = 'rejected', decision = 'reject', decision_team_id = null,
      rejection_notified_at = now(), stage_changed_at = now(), decided_by = auth.uid() where id = v_app.id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('email', v_app.applicant_email, 'cycle_name', v_app.cycle_name));
  end loop;
  return v_out;
end $$;

revoke execute on function public.set_application_decision(uuid, text, uuid, text), public.reallocation_list(), public.reject_for_email(uuid[]) from public, anon;
grant execute on function public.set_application_decision(uuid, text, uuid, text), public.reallocation_list(), public.reject_for_email(uuid[]) to authenticated;
