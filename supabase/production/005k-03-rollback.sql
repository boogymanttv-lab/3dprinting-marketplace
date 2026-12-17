-- Rollback of 005k-03: functions dropped; verification tables moved to rollback_archive_d52 (data kept). The wider outbox-kind / cron-task check lists and the claimed_until column are harmless and kept
-- (the application falls back to the 005k-02 behaviour only together with the previous application version: deploy the previous version FIRST, then run this file).
begin;
create schema if not exists rollback_archive_d52;
drop function if exists public.legal_mail_claim(integer, integer, integer); drop function if exists public.mail_other_sent_today(); drop function if exists public.legal_mail_mark_delivery(text, boolean); drop function if exists public.legal_health_summary(timestamptz);
drop function if exists public.seller_verification_start_batch(uuid, text, integer, integer); drop function if exists public.seller_verification_start(uuid, uuid, text, integer);
drop function if exists public.seller_verification_sweep(timestamptz, integer[], text); drop function if exists public.seller_verification_decide(uuid, uuid, text, text, text);
drop function if exists public.seller_verification_pending_notices(integer); drop function if exists public.seller_verification_mark_notified(uuid);
drop function if exists public.seller_verification_log(uuid, uuid, text, text, text); drop function if exists public.seller_verification_reasons(uuid); drop function if exists public.seller_verification_status_for(text[]);
do $$ declare sch text; begin
  if to_regclass('public.seller_verification_events') is not null then
    sch := 'rollback_archive_d52'; -- a repeated rollback archives into a time-stamped schema instead of failing
    if to_regclass(sch || '.seller_verification_events') is not null then sch := sch || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'); execute format('create schema if not exists %I', sch); end if;
    execute format('alter table public.seller_verification_events set schema %I', sch); end if;
  if to_regclass('public.seller_verification_cases') is not null then
    sch := 'rollback_archive_d52'; -- a repeated rollback archives into a time-stamped schema instead of failing
    if to_regclass(sch || '.seller_verification_cases') is not null then sch := sch || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'); execute format('create schema if not exists %I', sch); end if;
    execute format('alter table public.seller_verification_cases set schema %I', sch); end if;
end $$;
update public.legal_rules set config = config - 'reminder_days' - 'notice_basis' where key = 'seller_confirmation';
notify pgrst, 'reload schema';
commit;
