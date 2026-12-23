-- Faster Applicants, Interview times and Orientation lists. The access rules
-- are unchanged. Before, each row looked up the reader's role and teams again;
-- now they are worked out once per query (the "select" around each call) and
-- every row is compared with that list.
create function private.managed_team_ids(p_uid uuid default auth.uid()) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(t.id), '{}') from private.membership_of(p_uid) m join public.teams t
    on m.role = 'chairman' or (m.role = 'curator' and t.division_id = m.division_id) or (m.role = 'executive' and t.id = m.team_id)
$$;

-- Applications referred to a team the reader runs.
create function private.referred_application_ids(p_uid uuid default auth.uid()) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct r.application_id), '{}') from public.application_referrals r
   where r.to_team_id = any (private.managed_team_ids(p_uid))
$$;
revoke execute on function private.managed_team_ids(uuid), private.referred_application_ids(uuid) from public;
grant execute on function private.managed_team_ids(uuid), private.referred_application_ids(uuid) to authenticated, service_role;

-- Same rule as private.can_review_application_id, which the server functions still use.
alter policy "Reviewers read applications" on public.applications using (
  team_choices && (select private.managed_team_ids())
  or decision_team_id = any ((select private.managed_team_ids())::uuid[])
  or id = any ((select private.referred_application_ids())::uuid[]));

alter policy "Reviewers read slots" on public.interview_slots using (team_id = any ((select private.managed_team_ids())::uuid[]));
alter policy "Reviewers manage slots" on public.interview_slots
  using (team_id = any ((select private.managed_team_ids())::uuid[])) with check (team_id = any ((select private.managed_team_ids())::uuid[]));

alter policy "Board sees interested students" on public.orientation_signups
  using ((select private.is_chairman()) or team_ids && (select private.managed_team_ids()));
alter policy "Board marks attendance" on public.orientation_signups
  using ((select private.is_chairman()) or team_ids && (select private.managed_team_ids()))
  with check ((select private.is_chairman()) or team_ids && (select private.managed_team_ids()));

create index if not exists interview_slots_team_idx on public.interview_slots (team_id, starts_at);
