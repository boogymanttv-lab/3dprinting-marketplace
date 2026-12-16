-- Mission 005G: Production SQL 03 of 03 (delivery of plan notifications by e-mail). NOT APPLIED. Run only after the owner's approval.
-- Additive: two service-role-only functions that claim notifications for sending (with a lease, so two workers never send the same one) and record the
-- result (sent / retry with back-off / permanently failed / skipped). Applying this file sends nothing and starts nothing; the worker is a cron route
-- that is NOT scheduled in vercel.json and is switched on only by an environment flag.
begin;
set local lock_timeout='5s';
set local statement_timeout='1min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.plan_notifications') is null then raise exception 'Missing prerequisite (005g-02)'; end if;
end $$;

-- Claims up to p_limit notifications that are due. A claimed one is "sending" with a 10-minute lease: if the worker dies, the lease expires and the
-- notification is claimed again. After 5 attempts it is no longer claimed (it stays "failed" for the audit trail).
create or replace function public.claim_plan_notifications(p_limit integer default 10, p_now timestamptz default now())
returns table (id uuid, shop_id uuid, user_id uuid, kind text, payload jsonb, lease uuid, attempts integer)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then raise exception 'Invalid limit'; end if;
  return query
  with due as (
    select n.id as nid from public.plan_notifications n
     where n.email_state in ('pending','failed','sending') and n.email_next_attempt_at <= p_now and n.email_attempts < 5
     order by n.email_next_attempt_at, n.created_at
     limit p_limit for update skip locked
  )
  update public.plan_notifications n
     set email_state = 'sending', email_lease = gen_random_uuid(), email_attempts = n.email_attempts + 1,
         email_next_attempt_at = p_now + interval '10 minutes'
    from due where n.id = due.nid
  returning n.id, n.shop_id, n.user_id, n.kind, n.payload, n.email_lease, n.email_attempts;
end $$;

-- Records the outcome of one claim. Returns false when the lease no longer matches (someone else owns it now), so a late worker changes nothing.
--   sent       : the e-mail provider accepted it
--   test_sent  : a Sandbox test transport accepted it (stored as skipped, never as sent)
--   retry      : a transient error; tried again later with back-off (5, 10, 20, 40 minutes)
--   failed     : a permanent error (no address, rejected); not tried again
--   skipped    : nothing to send (for example the user has no e-mail address)
create or replace function public.finish_plan_notification(p_id uuid, p_lease uuid, p_result text, p_error text default null, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare n public.plan_notifications%rowtype;
begin
  if p_result not in ('sent','test_sent','retry','failed','skipped') then raise exception 'Invalid result'; end if;
  select * into n from public.plan_notifications where id = p_id for update;
  if not found or n.email_state <> 'sending' or n.email_lease is distinct from p_lease then return false; end if;
  if p_result = 'sent' then
    update public.plan_notifications set email_state = 'sent', email_sent_at = p_now, email_lease = null, email_error = null where id = p_id;
  elsif p_result = 'test_sent' then
    update public.plan_notifications set email_state = 'skipped', email_lease = null, email_error = 'test transport' where id = p_id;
  elsif p_result = 'skipped' then
    update public.plan_notifications set email_state = 'skipped', email_lease = null, email_error = left(coalesce(p_error, 'skipped'), 200) where id = p_id;
  elsif p_result = 'failed' or n.email_attempts >= 5 then
    update public.plan_notifications set email_state = 'failed', email_attempts = 5, email_lease = null, email_error = left(coalesce(p_error, 'failed'), 200) where id = p_id;
  else
    update public.plan_notifications set email_state = 'failed', email_lease = null, email_error = left(coalesce(p_error, 'retry'), 200),
      email_next_attempt_at = p_now + (interval '5 minutes' * power(2, n.email_attempts - 1)) where id = p_id;
  end if;
  return true;
end $$;

revoke all on function public.claim_plan_notifications(integer, timestamptz), public.finish_plan_notification(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_plan_notifications(integer, timestamptz), public.finish_plan_notification(uuid, uuid, text, text, timestamptz) to service_role;

do $$
begin
  if has_function_privilege('authenticated', 'public.claim_plan_notifications(integer,timestamptz)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finish_plan_notification(uuid,uuid,text,text,timestamptz)', 'EXECUTE') then
    raise exception 'Post-check failed: privileges';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback: see 005g-rollback.sql (drops only these two functions).
