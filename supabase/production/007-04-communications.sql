-- Independent service notices and in-app announcements. No messages are sent by this migration.
begin;
create table public.platform_announcements (
  id uuid primary key default gen_random_uuid(), request_key uuid unique not null,
  created_by uuid not null, title text not null check (char_length(title) between 1 and 150),
  body text not null check (char_length(body) between 1 and 12000),
  published_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.service_notices (
  id uuid primary key default gen_random_uuid(), request_key uuid unique not null, created_by uuid not null,
  reason text not null check (reason in ('security_incident','required_account_change','service_interruption')),
  justification text not null check (char_length(justification) between 10 and 1000),
  audience text not null check (audience in ('all','sellers','buyers','selected')),
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 12000),
  created_at timestamptz not null default now()
);
create table public.service_notice_recipients (
  notice_id uuid not null references public.service_notices(id), user_id uuid not null,
  queue_id uuid, primary key(notice_id,user_id)
);
alter table public.platform_announcements enable row level security;
alter table public.service_notices enable row level security;
alter table public.service_notice_recipients enable row level security;
revoke all on public.platform_announcements, public.service_notices, public.service_notice_recipients from public, anon, authenticated;
grant select on public.platform_announcements to authenticated;
grant all on public.platform_announcements, public.service_notices, public.service_notice_recipients to service_role;
create policy published_announcements on public.platform_announcements for select to authenticated using (published_at is not null and published_at<=now());

create function public.admin_communication_audience(p_audience text, p_offset integer, p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with eligible as (
    select u.id, u.email, exists(select 1 from public.shops s where s.owner_id=u.id) seller
    from auth.users u where u.deleted_at is null
  ), filtered as (
    select * from eligible where p_audience='all' or (p_audience='sellers' and seller) or (p_audience='buyers' and not seller)
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((
    select jsonb_agg(to_jsonb(x)) from (select id,email,seller from filtered order by id
    offset greatest(0,p_offset) limit greatest(1,least(p_limit,100))) x),'[]'::jsonb))
$$;

-- Only the server can call this function after the super-admin's explicit review.
-- The durable request key and recipient primary key prevent duplicate enqueues.
create function public.admin_queue_service_notice(p_key uuid, p_actor uuid, p_reason text, p_justification text,
  p_audience text, p_users uuid[], p_subject text, p_body text, p_html text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n uuid; u record; q uuid; total integer := 0;
begin
  if p_reason not in ('security_incident','required_account_change','service_interruption')
    or p_audience not in ('all','sellers','buyers','selected') or p_html is null then raise invalid_parameter_value; end if;
  insert into public.service_notices(request_key,created_by,reason,justification,audience,subject,body)
    values(p_key,p_actor,p_reason,p_justification,p_audience,p_subject,p_body)
    on conflict(request_key) do nothing returning id into n;
  if n is null then
    select id into n from public.service_notices where request_key=p_key;
    return jsonb_build_object('id',n,'count',(select count(*) from public.service_notice_recipients where notice_id=n));
  end if;
  for u in select a.id,a.email from auth.users a where a.deleted_at is null and a.email_confirmed_at is not null and a.email is not null
    and (p_audience='all' or (p_audience='sellers' and exists(select 1 from public.shops s where s.owner_id=a.id))
      or (p_audience='buyers' and not exists(select 1 from public.shops s where s.owner_id=a.id))
      or (p_audience='selected' and a.id=any(p_users))) order by a.id
  loop
    total := total+1;
    if total>5000 then raise exception 'audience too large'; end if;
    q := public.email_direct_enqueue('required_service_notice','high',jsonb_build_object(
      'from','3DPrintingBG <noreply@3dprintingbg.com>','to',u.email,'subject',p_subject,
      'html',p_html||'<!-- notice:'||n::text||' -->'),now());
    insert into public.service_notice_recipients(notice_id,user_id,queue_id) values(n,u.id,q);
  end loop;
  if total=0 then raise exception 'empty audience'; end if;
  return jsonb_build_object('id',n,'count',total);
end $$;
revoke all on function public.admin_communication_audience(text,integer,integer),
  public.admin_queue_service_notice(uuid,uuid,text,text,text,uuid[],text,text,text) from public, anon, authenticated;
grant execute on function public.admin_communication_audience(text,integer,integer),
  public.admin_queue_service_notice(uuid,uuid,text,text,text,uuid[],text,text,text) to service_role;

create function public.admin_service_notice_history() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) from (
    select s.id,s.subject,s.reason,s.audience,s.created_at,
      count(r.user_id) as recipients,
      count(*) filter(where q.state='pending') as pending,
      count(*) filter(where q.state='sent') as sent,
      count(*) filter(where q.state='failed') as failed
    from (select * from public.service_notices order by created_at desc limit 50) s
    left join public.service_notice_recipients r on r.notice_id=s.id
    left join public.email_direct_queue q on q.id=r.queue_id
    group by s.id,s.subject,s.reason,s.audience,s.created_at order by s.created_at desc
  ) n
$$;
revoke all on function public.admin_service_notice_history() from public, anon, authenticated;
grant execute on function public.admin_service_notice_history() to service_role;

commit;
