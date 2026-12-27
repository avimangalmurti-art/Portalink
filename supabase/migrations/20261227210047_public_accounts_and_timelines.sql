-- PREPARED ONLY. Review and approve this exact transaction before production use.
-- Keep compatibility columns, ownership/RLS, hidden work, citations, deletion
-- safeguards and existing follow/message relationships intact.
begin;

alter table public.profiles
  alter column is_private set default false,
  alter column show_journey set default true;

-- Stale clients may still submit either retired preference. Normalize those
-- fields before the existing cover guard and Journey store/mirror triggers.
-- This function writes no other rows and never bypasses the caller's RLS.
create or replace function portalink_private.enforce_public_account_and_timeline()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.is_private := false;
  new.show_journey := true;
  return new;
end;
$$;
revoke all on function portalink_private.enforce_public_account_and_timeline()
  from public, anon, authenticated, service_role;

drop trigger if exists profiles_00_public_account_timeline on public.profiles;
create trigger profiles_00_public_account_timeline
before insert or update of is_private, show_journey on public.profiles
for each row execute function portalink_private.enforce_public_account_and_timeline();

-- Updating show_journey deliberately uses the installed mirror trigger, so an
-- existing private legacy Then/Now pair (including framing) becomes readable
-- without deleting or rebuilding its owner store, modern pairs or saved order.
update public.profiles
set is_private = false, show_journey = true
where is_private is distinct from false or show_journey is distinct from true;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_public_accounts_and_timelines'
  ) then
    alter table public.profiles
      add constraint profiles_public_accounts_and_timelines
      check (is_private = false and show_journey = true);
  end if;
end;
$$;

-- Do not promote historical pending follows. Their status transition also
-- accepts some message requests, which is separate from making profiles public.
-- New follows already resolve to 'following' through follow_status_for_target.
notify pgrst, 'reload schema';
commit;
