begin;

-- Full-selection replacement for new clients. Keep set_project_featured_portals
-- unchanged: older clients still submit only placements outside the primary.
-- Writes stay in the existing private schema because feature/rank tables deny
-- direct client DML. The public API wrapper remains security invoker.
create function portalink_private.set_project_portal_memberships(p_project_id uuid, p_category_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  initial_profile_id uuid;
  owner_profile_id uuid;
  primary_category_id uuid;
  next_primary_id uuid;
  category_ids uuid[];
  locked_category_count integer;
  retained_primary_position integer;
begin
  perform public.require_active_account_session();

  select project.profile_id into initial_profile_id
  from public.projects project
  join public.profiles creator on creator.id = project.profile_id
  where project.id = p_project_id and creator.account_id = (select auth.uid());
  if not found then
    raise exception 'Only the owner can change this project''s Portals.' using errcode = '42501';
  end if;

  -- Arrangement saves also take the owner profile first. The project category
  -- cleanup triggers update this row, so taking it here avoids a reversed lock
  -- order and keeps concurrent account/curation changes out of this save.
  perform creator.id from public.profiles creator
  where creator.id = initial_profile_id and creator.account_id = (select auth.uid())
  for update of creator;
  if not found then
    raise exception 'Only the owner can change this project''s Portals.' using errcode = '42501';
  end if;

  if p_category_ids is null or cardinality(p_category_ids) = 0
    or array_ndims(p_category_ids) <> 1 then
    raise exception 'Keep this project in at least one Portal.' using errcode = '22023';
  end if;
  if array_position(p_category_ids, null::uuid) is not null then
    raise exception 'Choose valid Portals.' using errcode = '22023';
  end if;
  select array_agg(requested.category_id order by requested.first_ordinal)
    into category_ids
  from (
    select selection.category_id, min(selection.ordinal) as first_ordinal
    from unnest(p_category_ids) with ordinality as selection(category_id, ordinal)
    group by selection.category_id
  ) requested;

  -- Arrangement saves lock a category before its projects. Lock selected
  -- categories in a consistent order before this project's replacement lock,
  -- preventing deletion/ownership/visibility changes without reversing that
  -- lock order. SHARE also serializes category hiding with the public-cover
  -- guard; KEY SHARE would allow a concurrent is_hidden update.
  perform portal.id from public.portfolio_categories portal
  where portal.id = any(category_ids) and portal.profile_id = initial_profile_id
  order by portal.id for share of portal;
  get diagnostics locked_category_count = row_count;
  if locked_category_count <> cardinality(category_ids) then
    raise exception 'Choose Portals in your own Catalogue.' using errcode = '22023';
  end if;

  select project.profile_id, project.category_id
    into owner_profile_id, primary_category_id
  from public.projects project
  join public.profiles creator on creator.id = project.profile_id
  where project.id = p_project_id and creator.account_id = (select auth.uid())
  for no key update of project;
  if not found or owner_profile_id is distinct from initial_profile_id then
    raise exception 'Only the owner can change this project''s Portals.' using errcode = '42501';
  end if;
  next_primary_id := case when primary_category_id = any(category_ids)
    then primary_category_id else category_ids[1] end;

  -- Deleting a promoted feature invokes the existing rank-cleanup trigger.
  -- Restore only its previously saved rank; retained features are untouched.
  select ranked.position into retained_primary_position
  from public.portal_project_positions ranked
  where ranked.project_id = p_project_id and ranked.category_id = next_primary_id;

  if next_primary_id <> primary_category_id then
    -- Existing cover-privacy and Start Here/legacy Then-Now cleanup triggers
    -- deliberately run on a category change. Do not bypass their checks.
    update public.projects set category_id = next_primary_id where id = p_project_id;
  end if;

  delete from public.project_portal_features
  where project_id = p_project_id
    and (category_id = next_primary_id or category_id <> all(category_ids));
  insert into public.project_portal_features (project_id, category_id)
    select p_project_id, selection.category_id
    from unnest(category_ids) as selection(category_id)
    where selection.category_id <> next_primary_id
    on conflict (project_id, category_id) do nothing;

  delete from public.portal_project_positions
  where project_id = p_project_id and category_id <> all(category_ids);
  if retained_primary_position is not null then
    insert into public.portal_project_positions (category_id, project_id, position)
    values (next_primary_id, p_project_id, retained_primary_position)
    on conflict (category_id, project_id) do nothing;
  end if;
  return category_ids;
end;
$$;

revoke all on function portalink_private.set_project_portal_memberships(uuid, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function portalink_private.set_project_portal_memberships(uuid, uuid[]) to authenticated;

create function public.set_project_portal_memberships(p_project_id uuid, p_category_ids uuid[])
returns uuid[]
language sql
security invoker
set search_path = ''
as $$
  select portalink_private.set_project_portal_memberships(p_project_id, p_category_ids);
$$;
revoke all on function public.set_project_portal_memberships(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.set_project_portal_memberships(uuid, uuid[]) to authenticated;

-- This read-only capability probe prevents a client offering the new write
-- until this additive migration is deployed. It exposes no project data.
create function public.project_portal_memberships_available()
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$ select true; $$;
revoke all on function public.project_portal_memberships_available() from public, anon, authenticated, service_role;
grant execute on function public.project_portal_memberships_available() to authenticated;

notify pgrst, 'reload schema';
commit;
