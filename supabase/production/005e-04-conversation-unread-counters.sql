-- Mission 005E: Production release SQL 04 of 09 (unread counters). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/019_conversation_unread_counters.sql verbatim, wrapped with the Production guards used by 004c-05..17.
-- Run: scripts/production-migrate.ps1 (sets printingbg.supabase_project_ref), one file at a time, in numeric order.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if not (exists(select 1 from information_schema.columns where table_schema='public' and table_name='conversations' and column_name='seller_unread')) then raise exception 'Missing prerequisite objects for unread counters'; end if;
end $$;

-- Migration 019 (Mission 005C): maintain conversations.buyer_unread / seller_unread.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- Problem: the columns exist since migration 001 but nothing ever incremented them, so the
-- unread badge and the notification feed never showed an incoming message.
-- Fix: an AFTER INSERT trigger on public.messages bumps the counter of the participant who
-- did NOT send the message. The reader resets their own counter when opening the conversation
-- (existing "Participants can update conversations" policy; no policy is changed here).
-- SECURITY DEFINER with an empty search_path and qualified names; EXECUTE revoked from API roles.

create or replace function public.bump_conversation_unread()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations c
     set buyer_unread  = case when new.sender_id <> c.buyer_id then coalesce(c.buyer_unread, 0) + 1 else c.buyer_unread end,
         seller_unread = case when new.sender_id =  c.buyer_id then coalesce(c.seller_unread, 0) + 1 else c.seller_unread end
   where c.id = new.conversation_id;
  return new;
end;
$$;

revoke all on function public.bump_conversation_unread() from public, anon, authenticated;

drop trigger if exists on_message_created_unread on public.messages;
create trigger on_message_created_unread
  after insert on public.messages
  for each row execute function public.bump_conversation_unread();

do $$
begin
  if not (exists(select 1 from pg_trigger where tgname='on_message_created_unread' and tgrelid='public.messages'::regclass) and not has_function_privilege('anon','public.bump_conversation_unread()','EXECUTE') and not has_function_privilege('authenticated','public.bump_conversation_unread()','EXECUTE')) then
    raise exception 'Post-check failed: unread counter trigger installed, function private';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
