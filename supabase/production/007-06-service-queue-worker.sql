-- Additive, service-only claim. It never claims marketing or unrelated transactional mail.
begin;
create function public.growth_service_claim(p_limit integer default 10, p_now timestamptz default now())
returns table(id uuid, source text, priority text, payload jsonb, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query with candidates as (
    select q.id from public.email_direct_queue q
    where q.source='required_service_notice' and q.state='pending' and q.next_attempt_at<=p_now
      and (q.claimed_until is null or q.claimed_until<p_now)
      and exists(select 1 from public.service_notice_recipients r where r.queue_id=q.id)
    order by q.created_at limit greatest(1,least(p_limit,25)) for update skip locked
  ) update public.email_direct_queue q set claimed_until=p_now+interval '5 minutes'
    from candidates c where q.id=c.id returning q.id,q.source,q.priority,q.payload,q.attempts;
end $$;
revoke all on function public.growth_service_claim(integer,timestamptz) from public, anon, authenticated;
grant execute on function public.growth_service_claim(integer,timestamptz) to service_role;
commit;
