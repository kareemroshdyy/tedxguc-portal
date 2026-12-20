-- Semester reports: slides in the club's design, filled partly from the portal
-- (report_stats) and partly by hand. The Chairman owns a report; each Curator
-- edits the sections of their division. Only the Chairman creates or deletes.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) default private.active_season_id(),
  title text not null check (length(trim(title)) between 1 and 120),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  content jsonb not null default '{}'::jsonb,
  created_by uuid references public.users(id) default auth.uid(),
  updated_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select, insert, delete on public.reports to authenticated;
grant update (title, period_from, period_to) on public.reports to authenticated;
create policy "Board leads read reports" on public.reports for select to authenticated
  using (coalesce(private.my_role(), 'associate') in ('chairman', 'curator'));
create policy "Chairman creates reports" on public.reports for insert to authenticated with check (private.is_chairman());
create policy "Chairman edits report details" on public.reports for update to authenticated using (private.is_chairman());
create policy "Chairman deletes reports" on public.reports for delete to authenticated using (private.is_chairman());

-- Which division's Curator may edit a section (the Chairman may edit all).
create function private.report_section_division(p_key text) returns public.division_kind
language sql immutable set search_path = '' as $$
  select case p_key
    when 'social' then 'marketing' when 'media' then 'marketing'
    when 'partners' then 'operations' when 'xaccess' then 'operations' when 'events' then 'operations'
    when 'phases' then 'org_development' when 'talks' then 'talks'
    when 'team_org_development' then 'org_development' when 'team_talks' then 'talks' when 'team_marketing' then 'marketing' when 'team_operations' then 'operations'
  end::public.division_kind
$$;

create function public.save_report_section(p_report_id uuid, p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_key !~ '^[a-z_]{2,30}$' or p_value is null or length(p_value::text) > 200000 then raise exception 'invalid_section'; end if;
  if not (private.is_chairman() or (private.my_role() = 'curator' and exists (
      select 1 from public.memberships m join public.divisions d on d.id = m.division_id
       where m.user_id = auth.uid() and m.status = 'active' and m.season_id = private.active_season_id()
         and m.role = 'curator' and d.kind = private.report_section_division(p_key)))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.reports set content = jsonb_set(content, array[p_key], p_value, true), updated_by = auth.uid(), updated_at = now() where id = p_report_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Numbers the portal already knows for a period. Chairman and Curators.
create function public.report_stats(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := p_from::timestamptz; v_to timestamptz := (p_to + 1)::timestamptz;
begin
  if coalesce(private.my_role(), 'associate') not in ('chairman', 'curator') then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'meetings', (select jsonb_build_object(
        'board', count(*) filter (where type = 'board_meeting' and division_id is null and team_id is null),
        'division', count(*) filter (where division_id is not null and team_id is null),
        'team', count(*) filter (where team_id is not null),
        'general', count(*) filter (where type = 'general_assembly'),
        'workshops', count(*) filter (where type in ('workshop', 'session')),
        'total', count(*))
      from public.meetings where starts_at >= v_from and starts_at < v_to),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'date', e.starts_at, 'venue', e.venue,
        'registered', (select count(*) from public.registrations r where r.event_id = e.id and r.status = 'registered'),
        'checked_in', (select count(*) from public.registrations r where r.event_id = e.id and r.checked_in_at is not null),
        'spent', coalesce((select sum(t.amount_gross) from public.transactions t where t.event_id = e.id and t.status <> 'void' and t.kind::text in ('cash_out', 'bank_out')), 0),
        'speakers', (select count(*) from public.speakers s where s.event_id = e.id)) order by e.starts_at)
      from public.events e where e.starts_at >= v_from and e.starts_at < v_to), '[]'::jsonb),
    'sponsorships', coalesce((select jsonb_agg(jsonb_build_object('name', s.sponsor_name, 'amount', s.amount_egp) order by s.amount_egp desc)
      from public.sponsorships s where s.status = 'approved' and s.created_at >= v_from and s.created_at < v_to), '[]'::jsonb),
    'recruitment', (select jsonb_build_object(
        'applications', count(*), 'interviews', count(*) filter (where exists (select 1 from public.interview_slots i where i.application_id = a.id)),
        'accepted', count(*) filter (where a.stage = 'accepted' or a.decision = 'accept'))
      from public.applications a where a.created_at >= v_from and a.created_at < v_to),
    'orientation', (select count(*) from public.orientation_signups o where o.created_at >= v_from and o.created_at < v_to),
    'xaccess', jsonb_build_object(
      'partners', (select count(*) from public.xaccess_partners where is_active),
      'names', coalesce((select jsonb_agg(name order by name) from (select name from public.xaccess_partners where is_active order by name limit 8) x), '[]'::jsonb)),
    'website', jsonb_build_object(
      'events', (select count(*) from public.events where is_public),
      'talks', (select count(*) from public.speakers),
      'first_year', (select extract(year from min(starts_at))::int from public.events)),
    'teams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'division', d.name, 'division_kind', d.kind,
        'tasks_done', (select count(*) from public.tasks k where k.team_id = t.id and k.status = 'done' and coalesce(k.completed_at, k.created_at) >= v_from and coalesce(k.completed_at, k.created_at) < v_to),
        'tasks_open', (select count(*) from public.tasks k where k.team_id = t.id and k.status not in ('done', 'declined') and k.created_at < v_to),
        'meetings', (select count(*) from public.meetings m where m.team_id = t.id and m.starts_at >= v_from and m.starts_at < v_to),
        'attendance', (select round(100.0 * count(*) filter (where a.status in ('attended', 'late')) / nullif(count(*), 0))
                         from public.attendance a join public.meetings m on m.id = a.meeting_id where m.team_id = t.id and m.starts_at >= v_from and m.starts_at < v_to),
        'spent', coalesce((select sum(x.amount_gross) from public.transactions x where x.team_id = t.id and x.status <> 'void' and x.kind::text in ('cash_out', 'bank_out') and x.occurred_on >= p_from and x.occurred_on <= p_to), 0),
        'members', (select count(*) from public.memberships ms where ms.team_id = t.id and ms.status = 'active' and ms.season_id = t.season_id),
        'applications', (select count(*) from public.applications a where a.team_choices[1] = t.id and a.created_at >= v_from and a.created_at < v_to),
        'accepted', (select count(*) from public.applications a where coalesce(a.accepted_team_id, case when a.decision = 'accept' then a.decision_team_id end) = t.id and a.created_at >= v_from and a.created_at < v_to))
        order by d.kind, t.name)
      from public.teams t join public.divisions d on d.id = t.division_id where t.season_id = private.active_season_id()), '[]'::jsonb),
    'board', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'photo', o.photo_url, 'role', o.role, 'team', o.team, 'division', o.division)
        order by case o.role when 'chairman' then 0 when 'curator' then 1 else 2 end, o.division, o.team, o.name)
      from public.org_chart o where o.season_id = private.active_season_id() and o.status = 'active' and o.role in ('chairman', 'curator', 'executive')), '[]'::jsonb)
  );
end $$;
revoke execute on function public.save_report_section(uuid, text, jsonb), public.report_stats(date, date) from public, anon;
grant execute on function public.save_report_section(uuid, text, jsonb), public.report_stats(date, date) to authenticated;
