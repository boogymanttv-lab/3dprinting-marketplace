-- PROPOSAL (Mission 005C) — NOT applied, NOT tested against a real RLS setup yet.
-- Finding: the listing owner's RLS UPDATE policy lets the owner write moderation_status directly
-- (the edit form clears it on save). A moderator's flag is therefore advisory: an owner who calls
-- the API directly can clear it and set is_active = true.
-- Sketch: a BEFORE UPDATE trigger that rejects changes to moderation_* / flagged_* columns, and
-- re-activation of a flagged listing, unless the caller is the service role or an admin.
-- The product decision (what an edit should do after a flag: auto-clear, or send back to review)
-- must be made first; the edit form and /api/admin/listings/[id]/update would change with it.
create or replace function public.protect_listing_moderation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if old.moderation_status = 'flagged' and (
       new.moderation_status is distinct from old.moderation_status
    or new.moderation_note   is distinct from old.moderation_note
    or new.flagged_by        is distinct from old.flagged_by
    or new.flagged_at        is distinct from old.flagged_at
    or (new.is_active and not old.is_active)) then
    raise exception 'listing is under moderation' using errcode = '42501';
  end if;
  return new;
end $$;
-- create trigger protect_listing_moderation before update on public.listings
--   for each row execute function public.protect_listing_moderation();
