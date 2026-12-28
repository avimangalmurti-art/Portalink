-- Prepared only. Apply to the existing project only after separate approval.
-- Optional author text remains independent of the full project description.
begin;

alter table public.projects add column if not exists card_summary text not null default '';
alter table public.project_drafts add column if not exists card_summary text not null default '';

-- Existing deletion fencing uses explicit column grants. Extend only the new
-- author field; existing owner RLS and deletion-fence triggers still apply.
grant update (card_summary) on public.projects, public.project_drafts to authenticated;
grant insert (card_summary) on public.project_drafts to authenticated;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.projects'::regclass and conname='projects_card_summary_check') then
    alter table public.projects add constraint projects_card_summary_check
      check (char_length(card_summary) <= 80 and card_summary !~ E'[\r\n\u0085\u2028\u2029]');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.project_drafts'::regclass and conname='project_drafts_card_summary_check') then
    alter table public.project_drafts add constraint project_drafts_card_summary_check
      check (char_length(card_summary) <= 80 and card_summary !~ E'[\r\n\u0085\u2028\u2029]');
  end if;
end $$;

-- New names avoid ambiguous PostgREST overloads and retain every old signature.
-- Established functions retain authorization, access/date, media and revisions;
-- the additional summary write shares the same transaction.
create or replace function public.publish_project_card_fields(
  p_draft_id uuid,p_profile_id uuid,p_category_id uuid,p_title text,p_summary text,p_attachments jsonb,
  p_topic_keys text[],p_content_location text,p_geographic_scope text,p_geography_confidence real,
  p_made_on date,p_access_level text,p_card_summary text
) returns uuid language plpgsql security invoker set search_path=public as $$
declare project_id uuid;
begin
  if p_card_summary is null or char_length(p_card_summary)>80 or p_card_summary ~ E'[\r\n\u0085\u2028\u2029]' then
    raise exception 'Card summary must be one line of up to 80 characters.';
  end if;
  project_id := public.publish_project_citation_fields(p_draft_id,p_profile_id,p_category_id,p_title,p_summary,p_attachments,
    p_topic_keys,p_content_location,p_geographic_scope,p_geography_confidence,p_made_on,p_access_level);
  update public.projects set card_summary=btrim(p_card_summary)
    where id=project_id and profile_id=p_profile_id and public.owns_profile(profile_id);
  if not found then raise exception 'Only the project owner can save its card summary.'; end if;
  return project_id;
end $$;

revoke all on function public.publish_project_card_fields(uuid,uuid,uuid,text,text,jsonb,text[],text,text,real,date,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.publish_project_card_fields(uuid,uuid,uuid,text,text,jsonb,text[],text,text,real,date,text,text) to authenticated;

create or replace function public.update_project_card_fields(
  p_project_id uuid,p_profile_id uuid,p_title text,p_summary text,p_kept jsonb,p_added jsonb,
  p_expected_revision text,p_made_on date,p_access_level text,p_card_summary text
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare result jsonb;
begin
  if p_card_summary is null or char_length(p_card_summary)>80 or p_card_summary ~ E'[\r\n\u0085\u2028\u2029]' then
    raise exception 'Card summary must be one line of up to 80 characters.';
  end if;
  result := public.update_project_citation_fields(p_project_id,p_profile_id,p_title,p_summary,p_kept,p_added,
    p_expected_revision,p_made_on,p_access_level);
  update public.projects set card_summary=btrim(p_card_summary)
    where id=p_project_id and profile_id=p_profile_id and public.owns_profile(profile_id);
  if not found then raise exception 'Only the project owner can save its card summary.'; end if;
  return result;
end $$;

revoke all on function public.update_project_card_fields(uuid,uuid,text,text,jsonb,jsonb,text,date,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.update_project_card_fields(uuid,uuid,text,text,jsonb,jsonb,text,date,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
