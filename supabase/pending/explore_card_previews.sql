-- Prepared only; requires separate approval before production application.
-- A feed projection, not a replacement project reader. Existing RLS, membership,
-- cover selection, ordering and cursor rules remain in project_feed_page.
begin;

create or replace function public.project_feed_preview_page(
  p_scope text default 'global',
  p_before_date timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 31
)
returns table(project jsonb, creator jsonb, category jsonb, cover jsonb)
language sql stable security invoker
set search_path = public
as $$
  select
    feed.project || jsonb_build_object('summary', case
      when char_length(normalized.description) <= 240 then normalized.description
      -- Include the next character when finding the last whole word. A single
      -- oversized word yields no preview rather than a broken word or just dots.
      when trimmed.description <> '' then trimmed.description || '...'
      else '' end),
    feed.creator, feed.category, feed.cover
  from public.project_feed_page(p_scope, p_before_date, p_before_id, p_limit) feed
  cross join lateral (
    select btrim(regexp_replace(coalesce(feed.project->>'summary', ''), '[[:space:]]+', ' ', 'g')) as description
  ) normalized
  cross join lateral (
    select btrim(regexp_replace(left(normalized.description, 238), '[^[:space:]]+$', '')) as description
  ) trimmed;
$$;

revoke all on function public.project_feed_preview_page(text, timestamptz, uuid, integer) from public;
grant execute on function public.project_feed_preview_page(text, timestamptz, uuid, integer) to anon, authenticated;

-- Keep Explore's existing description substring search complete without sending
-- full descriptions to cards. Terms are normalized by the existing JS rule.
-- This does not change discovery ranking or provide a second content listing.
create or replace function public.match_explore_project_previews(
  p_project_ids uuid[],
  p_terms text[]
)
returns setof uuid
language sql stable security invoker
set search_path = public
as $$
  select p.id
  from public.projects p
  join public.profiles u on u.id = p.profile_id
  join public.portfolio_categories c on c.id = p.category_id and c.profile_id = p.profile_id
  cross join lateral (
    select string_agg(tag #>> '{}', ' ' order by position) as text
    from jsonb_array_elements(case when jsonb_typeof(p.design->'tags') = 'array'
      then p.design->'tags' else '[]'::jsonb end) with ordinality tags(tag, position)
    where jsonb_typeof(tag) = 'string' and tag #>> '{}' <> ''
  ) tags
  cross join lateral (
    select lower(concat_ws(' ', nullif(p.title, ''), nullif(p.summary, ''),
      nullif(u.name, ''), nullif(tags.text, ''))) as text
  ) searchable
  where (select auth.uid()) is not null
    and cardinality(p_project_ids) between 1 and 200
    and cardinality(p_terms) > 0
    and p.id = any(p_project_ids)
    and not p.is_hidden and not c.is_hidden and not u.is_private
    and not exists (
      select 1 from public.direct_message_blocks b
      join public.profiles viewer on viewer.id = b.blocker_profile_id
      where viewer.account_id = (select auth.uid()) and b.blocked_profile_id = p.profile_id
    )
    and not exists (
      select 1 from unnest(p_terms) term
      where term is null or term = '' or strpos(searchable.text, term) = 0
    )
  order by array_position(p_project_ids, p.id);
$$;

revoke all on function public.match_explore_project_previews(uuid[], text[]) from public, anon;
grant execute on function public.match_explore_project_previews(uuid[], text[]) to authenticated;

notify pgrst, 'reload schema';
commit;
