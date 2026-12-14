-- Prepared follow-up only; requires separate Production approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production';
  end if;
end $$;

-- NULL denotes older lifecycle state awaiting owner review when inactive.
alter table public.profiles add column admin_suspended boolean;
alter table public.profiles add column lifecycle_shop_paused boolean not null default false;

create function public.guard_account_lifecycle() returns trigger
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
begin
  if current_user in ('authenticated','anon') and (
    new.email is distinct from old.email
    or new.is_deactivated is distinct from old.is_deactivated or new.deactivated_at is distinct from old.deactivated_at
    or new.admin_suspended is distinct from old.admin_suspended
    or new.lifecycle_shop_paused is distinct from old.lifecycle_shop_paused
  ) then raise exception 'Protected account lifecycle' using errcode='42501'; end if;
  return new;
end $$;
revoke execute on function public.guard_account_lifecycle() from public,anon,authenticated;
create trigger guard_account_lifecycle before update on public.profiles
  for each row execute function public.guard_account_lifecycle();

create function public.change_account_lifecycle(p_actor uuid,p_target uuid,p_action text) returns boolean
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  actor public.profiles%rowtype;
  target public.profiles%rowtype;
  paused boolean;
  suspended boolean;
  affected integer;
  ranks jsonb := '{"user":0,"moderator":1,"operator":2,"super_admin":3}';
begin
  perform 1 from public.profiles where id in (p_actor,p_target) order by id for update;
  select * into actor from public.profiles where id=p_actor;
  select * into target from public.profiles where id=p_target;
  if actor.id is null or target.id is null or p_action is null then
    raise exception 'Account operation denied' using errcode='42501';
  end if;
  if p_action='admin-toggle' then
    if actor.id=target.id or actor.is_deactivated or actor.admin_suspended is true
      or coalesce((ranks->>actor.role)::int,-1)<2
      or (ranks->>target.role) is null or (ranks->>actor.role)::int<=(ranks->>target.role)::int
    then raise exception 'Account operation denied' using errcode='42501'; end if;
    suspended := not target.is_deactivated;
  else
    if actor.id<>target.id or p_action not in ('deactivate','reactivate')
      or target.admin_suspended is true or (target.is_deactivated and target.admin_suspended is null)
    then raise exception 'Account operation denied' using errcode='42501'; end if;
    if target.is_deactivated=(p_action='deactivate') then return false; end if;
    suspended := false;
  end if;

  if (p_action='admin-toggle' and suspended) or p_action='deactivate' then
    update public.shops set is_active=false where owner_id=p_target and is_active;
    get diagnostics affected=row_count;
    update public.profiles set is_deactivated=true,deactivated_at=now(),
      admin_suspended=suspended,lifecycle_shop_paused=affected>0 where id=p_target;
    return true;
  end if;
  paused := target.lifecycle_shop_paused or (p_action='admin-toggle' and target.admin_suspended is null);
  update public.profiles set is_deactivated=false,deactivated_at=null,admin_suspended=false,
    lifecycle_shop_paused=false where id=p_target;
  if paused then update public.shops set is_active=true where owner_id=p_target; end if;
  return p_action='reactivate';
end $$;
revoke execute on function public.change_account_lifecycle(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.change_account_lifecycle(uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
