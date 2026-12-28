-- PREPARED ONLY. This additive proposal has not been applied to production.
-- Compare shared_profile_bundle with its live definition before application.
-- Retains the existing banner URL, Storage objects, ownership RLS and grants.
begin;
alter table public.profiles add column if not exists banner_framing jsonb;
comment on column public.profiles.banner_framing is
  'Original-source-bound profile banner framing: sourceUrl, x/y in [0,1], zoom in [1,3].';
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
    where conrelid='public.profiles'::regclass and conname='profiles_banner_framing_valid') then
    alter table public.profiles add constraint profiles_banner_framing_valid check (
      banner_framing is null or coalesce(case when jsonb_typeof(banner_framing)='object' then
        banner_url is not null and banner_url<>''
        and banner_framing ?& array['sourceUrl','x','y','zoom']
        and banner_framing-'sourceUrl'-'x'-'y'-'zoom'='{}'::jsonb
        and jsonb_typeof(banner_framing->'sourceUrl')='string'
        and banner_framing->>'sourceUrl'=banner_url
        and jsonb_typeof(banner_framing->'x')='number' and banner_framing->'x' between '0'::jsonb and '1'::jsonb
        and jsonb_typeof(banner_framing->'y')='number' and banner_framing->'y' between '0'::jsonb and '1'::jsonb
        and jsonb_typeof(banner_framing->'zoom')='number' and banner_framing->'zoom' between '1'::jsonb and '3'::jsonb
      else false end,false)
    );
  end if;
end;
$$;
-- The existing profile owner policy remains responsible for authorization.
grant update (banner_framing) on public.profiles to authenticated;

-- Older clients replace/remove banner_url without knowing about crop metadata.
-- Clear only an unchanged old frame; new bound framing is validated above.
create or replace function portalink_private.clear_replaced_profile_banner_framing()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
  if new.banner_url is distinct from old.banner_url
    and new.banner_framing is not distinct from old.banner_framing then
    new.banner_framing := null;
  end if;
  return new;
end;
$$;
revoke all on function portalink_private.clear_replaced_profile_banner_framing()
  from public,anon,authenticated,service_role;
drop trigger if exists profiles_clear_replaced_banner_framing on public.profiles;
create trigger profiles_clear_replaced_banner_framing
  before update of banner_url on public.profiles for each row
  execute function portalink_private.clear_replaced_profile_banner_framing();

create or replace function public.shared_profile_bundle(profile_id uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
  with visible_profile as (
    select u.* from public.profiles u where u.id=$1 and not u.is_private
  ), visible_categories as (
    select c.* from public.portfolio_categories c join visible_profile u on u.id=c.profile_id where not c.is_hidden
  ), visible_projects as (
    select p.* from public.projects p join visible_categories c on c.id=p.category_id and c.profile_id=p.profile_id
    where p.profile_id=$1 and not p.is_hidden
  ), cover_rows as (
    select distinct a.* from visible_projects p
    cross join lateral (
      (select x.* from public.project_attachments x where x.project_id=p.id
       order by x.is_cover desc,(x.kind='image') desc,x.position,x.id limit 1)
      union all
      (select x.* from public.project_attachments x where x.project_id=p.id and x.kind='image'
       order by x.position,x.id limit 1)
    ) a
  ) select jsonb_build_object(
    'profile',jsonb_build_object('id',u.id,'name',u.name,'handle',u.handle,'headline',u.headline,
      'location',u.location,'avatar_url',u.avatar_url,'banner_url',u.banner_url,'banner_framing',u.banner_framing,'nav_heading',u.nav_heading,'stats',u.stats,
      'social_links',u.social_links,'links',u.links,'is_private',false,
      'show_outgoing_citations',coalesce((to_jsonb(u)->>'show_outgoing_citations')::boolean,true),
      'show_incoming_citations',coalesce((to_jsonb(u)->>'show_incoming_citations')::boolean,true),
      'show_journey',coalesce((to_jsonb(u)->>'show_journey')::boolean,false),
      'then_now',case when to_jsonb(u)->>'show_journey'='true'
        and exists (select 1 from visible_projects p where p.id::text=to_jsonb(u)->'then_now'->>'then')
        and exists (select 1 from visible_projects p where p.id::text=to_jsonb(u)->'then_now'->>'now')
        then to_jsonb(u)->'then_now' else null end,
      'portfolio_headline',to_jsonb(u)->'portfolio_headline','school',to_jsonb(u)->'school','availability',to_jsonb(u)->'availability',
      'contact_email_public',coalesce((to_jsonb(u)->>'contact_email_public')::boolean,false),
      'contact_email',case when to_jsonb(u)->>'contact_email_public'='true' then to_jsonb(u)->'contact_email' else null end,
      'allow_pdf_download',coalesce((to_jsonb(u)->>'allow_pdf_download')::boolean,true),
      'start_here_project_id',case when exists (select 1 from visible_projects p where p.id::text=to_jsonb(u)->>'start_here_project_id') then to_jsonb(u)->'start_here_project_id' else null end,
      'public_appearance',u.public_appearance,'project_grid_columns',u.project_grid_columns),
    'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'profile_id',c.profile_id,
      'label',c.label,'icon_name',c.icon_name,'format',c.format,'blurb',c.blurb,'position',c.position,'is_hidden',false)
      order by c.position,c.id) from visible_categories c),'[]'::jsonb),
    'projects',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'profile_id',p.profile_id,'category_id',p.category_id,
      'title',p.title,'summary',p.summary,'design',p.design,'position',p.position,'is_hidden',false,'is_pinned',p.is_pinned,
      'made_in',to_jsonb(p)->'made_in','field',to_jsonb(p)->'field','story_answers',to_jsonb(p)->'story_answers',
      'made_on',p.made_on,'citation_permitted',p.citation_permitted,
      'published_at',p.published_at,'revision',p.revision,'cover_thumbnail',to_jsonb(p)->'cover_thumbnail',
      'topic_keys',p.topic_keys,'content_location',p.content_location,'geographic_scope',p.geographic_scope,
      'geography_confidence',p.geography_confidence,
      'kind',(select a.kind from cover_rows a where a.project_id=p.id
        order by a.is_cover desc,(a.kind='image') desc,a.position,a.id limit 1),
      'page_count',coalesce((select case when a.kind='document'
        then public.attachment_page_count(a.metadata) else 0 end from cover_rows a where a.project_id=p.id
        order by a.is_cover desc,(a.kind='image') desc,a.position,a.id limit 1),0))
      || case when to_jsonb(p) ? 'then_now_caption' then jsonb_build_object('then_now_caption',to_jsonb(p)->'then_now_caption') else '{}'::jsonb end
      order by p.made_on desc,p.published_at desc,p.id) from visible_projects p),'[]'::jsonb),
    'citations',public.public_profile_citations($1),
    'attachments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'project_id',a.project_id,'kind',a.kind,
      'file_name',a.file_name,'display_name',a.display_name,'extension',a.extension,'mime_type',a.mime_type,
      'size_bytes',a.size_bytes,'type_label',a.type_label,'storage_path',a.storage_path,'status',a.status,
      'is_cover',a.is_cover,'position',a.position,'metadata',
      coalesce((select jsonb_object_agg(key,value) from jsonb_each(case when jsonb_typeof(a.metadata)='object' then a.metadata else '{}'::jsonb end)
        where key in ('multipart','durationSeconds','pageCount','widthPixels','heightPixels','aspectRatio',
          'processingError','failedPage','coverPageNumber','coverFrame','playbackVideo')),'{}'::jsonb)
      || case when jsonb_typeof(a.metadata->'renderedPages')='array' then jsonb_build_object('renderedPages',coalesce((
        select jsonb_agg(page) from (
          select page from jsonb_array_elements(a.metadata->'renderedPages') page
          where page->>'attachmentId'=a.id and page->>'withinDocumentIndex'=case
            when a.metadata->>'coverPageNumber' ~ '^[1-9][0-9]*$' then a.metadata->>'coverPageNumber' else '1' end
          limit 1
        ) selected_page),'[]'::jsonb)) else '{}'::jsonb end)
      order by a.project_id,a.position,a.id) from cover_rows a),'[]'::jsonb)
  ) from visible_profile u;
$$;
notify pgrst,'reload schema';
commit;
