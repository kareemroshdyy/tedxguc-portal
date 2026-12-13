-- Teams open and close by their free interview times (0076). The old "seats"
-- limit has no screen any more, but still refused applicants once reached.
drop trigger if exists applications_check_limit on public.applications;
