-- Add an applicant from the portal (walk-ins, people who couldn't use the form).
-- Chairman: any team. Curators and Executives: a first choice in a team they run.
-- Optionally books one of that team's free interview times right away.
-- The same one-application-per-email-or-phone rule applies (trigger).
create function public.add_applicant(
  p_cycle_id uuid, p_name text, p_email text, p_phone text, p_guc_id text, p_major text,
  p_team_choices uuid[], p_slot_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cycle public.recruitment_cycles;
  v_id uuid;
  v_slot public.interview_slots;
begin
  if coalesce(private.my_role(), 'associate') not in ('chairman', 'curator', 'executive') then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_cycle from public.recruitment_cycles where id = p_cycle_id and kind = 'associates' and season_id = private.active_season_id();
  if not found then raise exception 'cycle_not_open'; end if;
  if length(trim(coalesce(p_name, ''))) = 0 or length(p_name) > 120 then raise exception 'invalid_name'; end if;
  if lower(trim(coalesce(p_email, ''))) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email'; end if;
  if p_team_choices is null or cardinality(p_team_choices) not between 1 and 2
     or cardinality(p_team_choices) <> (select count(distinct t.id) from public.teams t where t.id = any (p_team_choices) and t.season_id = v_cycle.season_id) then
    raise exception 'invalid_team_choices';
  end if;
  if not private.can_manage_team(p_team_choices[1]) then raise exception 'not_allowed' using errcode = '42501'; end if;

  insert into public.applications (cycle_id, applicant_name, applicant_email, applicant_phone, team_choices, answers, status_token_hash, consent_at)
  values (p_cycle_id, trim(p_name), lower(trim(p_email)), nullif(trim(coalesce(p_phone, '')), ''), p_team_choices,
          jsonb_strip_nulls(jsonb_build_object('guc_id', nullif(trim(coalesce(p_guc_id, '')), ''), 'major', nullif(trim(coalesce(p_major, '')), ''), 'added_by', auth.uid())),
          private.hash_token(private.new_token()), now())
  returning id into v_id;

  if p_slot_id is not null then
    select * into v_slot from public.interview_slots where id = p_slot_id for update;
    if not found or v_slot.cycle_id <> p_cycle_id or v_slot.team_id <> p_team_choices[1] or v_slot.starts_at <= now() then raise exception 'slot_not_found'; end if;
    if v_slot.application_id is not null then raise exception 'slot_taken'; end if;
    update public.interview_slots set application_id = v_id, booked_at = now() where id = v_slot.id;
    update public.applications set stage = 'interview', stage_changed_at = now() where id = v_id;
  end if;
  return v_id;
end $$;
revoke execute on function public.add_applicant(uuid, text, text, text, text, text, uuid[], uuid) from public, anon;
grant execute on function public.add_applicant(uuid, text, text, text, text, text, uuid[], uuid) to authenticated;
