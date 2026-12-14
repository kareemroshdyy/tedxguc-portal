-- 8 emails at once each second could land as two bursts inside one second when
-- the network is uneven. Hand out 4 every 0.6 seconds instead (about 6 a
-- second), which stays under Resend's 10 a second even with delays.
do $$
declare
  v_def text := pg_get_functiondef('public.claim_emails()'::regprocedure);
  v_new text := replace(replace(v_def, 'limit 8', 'limit 4'), 'v_now + interval ''1 second''', 'v_now + interval ''600 milliseconds''');
begin
  if v_new not like '%limit 4%' or v_new not like '%600 milliseconds%' then raise exception 'claim_emails changed: update this migration'; end if;
  execute v_new;
end $$;
