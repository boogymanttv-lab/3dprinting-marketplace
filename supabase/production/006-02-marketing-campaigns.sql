begin;
create table if not exists public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  request_key uuid unique not null,
  created_by uuid not null,
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 12000),
  audience text not null check (audience in ('all','sellers','buyers','selected')),
  selected_ids uuid[] not null default '{}',
  state text not null check (state in ('draft','queued')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.marketing_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.marketing_campaigns(id),
  user_id uuid not null,
  state text not null default 'pending' check (state in ('pending','sent','failed','skipped','uncertain')),
  attempts integer not null default 0,
  first_attempt_at timestamptz,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  provider_id text unique,
  sent_at timestamptz,
  unique(campaign_id,user_id)
);
create index if not exists marketing_campaign_due on public.marketing_campaign_recipients(next_at) where state = 'pending';
alter table public.marketing_campaigns enable row level security;
alter table public.marketing_campaign_recipients enable row level security;
revoke all on public.marketing_campaigns, public.marketing_campaign_recipients from public, anon, authenticated;
grant select, insert, update on public.marketing_campaigns, public.marketing_campaign_recipients to service_role;

create or replace function public.marketing_campaign_audience(p_audience text, p_selected uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'email',m.email) order by m.user_id),'[]'::jsonb)
  from public.marketing_recipients() m
  where p_audience='all'
    or (p_audience='sellers' and exists(select 1 from public.shops s where s.owner_id=m.user_id))
    or (p_audience='buyers' and not exists(select 1 from public.shops s where s.owner_id=m.user_id))
    or (p_audience='selected' and m.user_id=any(p_selected));
$$;

create or replace function public.marketing_campaign_save(p_key uuid, p_id uuid, p_actor uuid, p_subject text, p_body text, p_audience text, p_send boolean, p_users uuid[])
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare c uuid;
begin
  if p_id is not null then
    select id into c from public.marketing_campaigns where id=p_id and state='draft' for update;
    if c is null then raise exception 'draft unavailable'; end if;
    update public.marketing_campaigns set subject=p_subject, body=p_body, audience=p_audience,
      selected_ids=case when p_audience='selected' then coalesce(p_users,'{}') else '{}'::uuid[] end,
      state=case when p_send then 'queued' else 'draft' end, updated_at=now() where id=c;
  else
    insert into public.marketing_campaigns(request_key,created_by,subject,body,audience,state,selected_ids)
      values (p_key,p_actor,p_subject,p_body,p_audience,case when p_send then 'queued' else 'draft' end,
        case when p_audience='selected' then coalesce(p_users,'{}') else '{}'::uuid[] end)
      on conflict (request_key) do nothing returning id into c;
    if c is null then
      select id into c from public.marketing_campaigns where request_key=p_key;
      return c;
    end if;
  end if;
  if p_send then
    if coalesce(cardinality(p_users),0)=0 then raise exception 'empty audience'; end if;
    insert into public.marketing_campaign_recipients(campaign_id,user_id)
      select c, x from (select distinct unnest(p_users) as x) q;
  end if;
  return c;
end $$;

create or replace function public.marketing_campaign_claim(p_limit integer)
returns table(id uuid, campaign_id uuid, user_id uuid, lease_token uuid, first_attempt_at timestamptz, subject text, body text)
language sql security definer set search_path = public, pg_temp as $$
  with candidates as (
    select r.id from public.marketing_campaign_recipients r
    where r.state='pending' and r.next_at<=now() and (r.lease_until is null or r.lease_until<now())
    order by r.next_at, r.id for update skip locked limit greatest(1,least(p_limit,25))
  ), claimed as (
    update public.marketing_campaign_recipients r set lease_token=gen_random_uuid(), lease_until=now()+interval '5 minutes'
    from candidates where r.id=candidates.id returning r.*
  ) select r.id,r.campaign_id,r.user_id,r.lease_token,r.first_attempt_at,c.subject,c.body
    from claimed r join public.marketing_campaigns c on c.id=r.campaign_id;
$$;

-- Recheck eligibility immediately before the provider call. No client access to addresses.
create or replace function public.marketing_campaign_address(p_id uuid, p_token uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select p.email from public.marketing_campaign_recipients r join public.profiles p on p.id=r.user_id
  where r.id=p_id and r.lease_token=p_token and r.state='pending' and r.lease_until>now()
    and p.email is not null and not coalesce(p.is_deactivated,false) and public.marketing_opted_in(p.id);
$$;

create or replace function public.marketing_campaign_finish(p_id uuid, p_token uuid, p_state text, p_provider text, p_next timestamptz, p_attempt boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_state not in ('pending','sent','failed','skipped','uncertain') then raise exception 'invalid state'; end if;
  update public.marketing_campaign_recipients set state=p_state, provider_id=coalesce(p_provider,provider_id),
    sent_at=case when p_state='sent' then now() else sent_at end,
    attempts=attempts+case when p_attempt then 1 else 0 end,
    first_attempt_at=case when p_attempt then coalesce(first_attempt_at,now()) else first_attempt_at end,
    next_at=coalesce(p_next,now()),lease_token=null,lease_until=null
    where id=p_id and lease_token=p_token and state='pending';
  return found;
end $$;

create or replace function public.marketing_campaign_start(p_id uuid,p_token uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.marketing_campaign_recipients set first_attempt_at=coalesce(first_attempt_at,now())
  where id=p_id and lease_token=p_token and state='pending' and lease_until>now();
  return found;
end $$;

-- Webhook events may arrive before the send result is stored. Read the durable event history at display time.
create or replace function public.marketing_campaign_history()
returns table(id uuid, subject text, body text, audience text, selected_ids uuid[], state text, created_at timestamptz, stats jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id,c.subject,c.body,c.audience,c.selected_ids,c.state,c.created_at,
    jsonb_build_object('pending',count(r.id) filter(where r.state='pending'),
      'sent',count(r.id) filter(where r.state='sent'), 'failed',count(r.id) filter(where r.state in ('failed','uncertain')),
      'skipped',count(r.id) filter(where r.state='skipped'),
      'delivered',count(r.id) filter(where ev.delivered),
      'bounced',count(r.id) filter(where ev.bounced),
      'unsubscribed',count(r.id) filter(where wd.withdrawn))
  from (select * from public.marketing_campaigns order by created_at desc limit 30) c
  left join public.marketing_campaign_recipients r on r.campaign_id=c.id
  left join lateral (select bool_or(e.event_type='email.delivered') delivered, bool_or(e.event_type in ('email.bounced','email.suppressed','email.complained')) bounced
    from public.email_provider_events e where e.provider_message_id=r.provider_id) ev on true
  left join lateral (select bool_or(cr.decision='withdrawn') withdrawn from public.consent_records cr
    where cr.subject_id=r.user_id and cr.purpose='marketing_email' and cr.created_at>=c.created_at) wd on true
  group by c.id,c.subject,c.body,c.audience,c.selected_ids,c.state,c.created_at order by c.created_at desc;
$$;
revoke all on function public.marketing_campaign_audience(text,uuid[]),public.marketing_campaign_save(uuid,uuid,uuid,text,text,text,boolean,uuid[]),
  public.marketing_campaign_claim(integer),public.marketing_campaign_address(uuid,uuid),
  public.marketing_campaign_finish(uuid,uuid,text,text,timestamptz,boolean),public.marketing_campaign_start(uuid,uuid),public.marketing_campaign_history() from public,anon,authenticated;
grant execute on function public.marketing_campaign_audience(text,uuid[]),public.marketing_campaign_save(uuid,uuid,uuid,text,text,text,boolean,uuid[]),
  public.marketing_campaign_claim(integer),public.marketing_campaign_address(uuid,uuid),
  public.marketing_campaign_finish(uuid,uuid,text,text,timestamptz,boolean),public.marketing_campaign_start(uuid,uuid),public.marketing_campaign_history() to service_role;
commit;
