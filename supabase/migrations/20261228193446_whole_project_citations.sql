-- Prepared for explicit review/application to the existing project only.
-- Adds no table/column, backfill, media identity or Storage change. Existing
-- image/page target branches, note privileges, source rules and uniqueness stay.
begin;

create or replace function public.resolve_citation_item(p_item_id text, p_require_citable boolean default false)
returns jsonb language sql stable security definer set search_path=public as $$
  with target as (
    select a.id,a.project_id,a.kind,a.position,a.storage_path,a.metadata,null::integer as page_number
      from public.project_attachments a where a.citation_id::text=p_item_id and a.kind='image'
    union all
    select a.id,a.project_id,a.kind,a.position,a.storage_path,a.metadata,page.source_page_number
      from public.project_pages page join public.project_attachments a on a.id=page.attachment_id
      where page.id::text=p_item_id and a.kind='document'
        and page.source_page_number<=public.attachment_page_count(a.metadata)
  )
  select jsonb_build_object('id',p_item_id,'attachmentId',t.id,'projectId',p.id,
    'creatorId',creator.id,'creator',creator.name,'projectTitle',p.title,
    'madeOn',p.made_on,'citable',p.citation_permitted,
    'kind',case when t.kind='image' then 'image' else 'page' end,
    'number',coalesce(t.page_number,(select count(*) from public.project_attachments other
      where other.project_id=p.id and other.kind='image' and (other.position,other.id)<=(t.position,t.id))),
    'documentStoragePath',case when t.page_number is not null then t.storage_path end,
    'storagePath',case when t.page_number is null then t.storage_path else
      (select page->>'storagePath' from jsonb_array_elements(case when jsonb_typeof(t.metadata->'renderedPages')='array' then t.metadata->'renderedPages' else '[]'::jsonb end) page
        where page->>'withinDocumentIndex'=t.page_number::text limit 1) end)
  from target t join public.projects p on p.id=t.project_id
    join public.profiles creator on creator.id=p.profile_id
    join public.portfolio_categories portal on portal.id=p.category_id
  where not p.is_hidden and not creator.is_private and not portal.is_hidden
    and (not p_require_citable or p.citation_permitted)
  union all
  select jsonb_build_object('id','project:'||p.id::text,'attachmentId',null,'projectId',p.id,
    'creatorId',creator.id,'creator',creator.name,'projectTitle',p.title,
    'madeOn',p.made_on,'citable',p.citation_permitted,'kind','project','number',null,
    'storagePath',null,'documentStoragePath',null,'categoryId',p.category_id,
    'projectSummary',p.summary,'coverThumbnail',p.cover_thumbnail)
  from public.projects p
    join public.profiles creator on creator.id=p.profile_id
    join public.portfolio_categories portal on portal.id=p.category_id and portal.profile_id=p.profile_id
  where 'project:'||p.id::text=p_item_id
    and not p.is_hidden and not creator.is_private and not portal.is_hidden
    and p.pending_deletion_at is null and creator.pending_deletion_at is null and portal.pending_deletion_at is null
    and not deletion_private.profile_pending(creator.id) and not deletion_private.account_pending(creator.account_id)
    and public.is_account_session_active()
    and not exists (
      select 1 from public.direct_message_blocks blocked join public.profiles viewer on viewer.account_id=(select auth.uid())
      where (blocked.blocker_profile_id=viewer.id and blocked.blocked_profile_id=creator.id)
        or (blocked.blocker_profile_id=creator.id and blocked.blocked_profile_id=viewer.id)
    )
    and (not p_require_citable or p.citation_permitted);
$$;

create or replace function public.citation_target(p_item_id text)
returns table (project_id uuid, creator_id uuid, label text)
language sql stable security definer set search_path=public as $$
  select a.project_id,p.profile_id,'image ' ||
    (select count(*) from public.project_attachments other where other.project_id=a.project_id
      and other.kind='image' and (other.position,other.id)<=(a.position,a.id))::text
  from public.project_attachments a join public.projects p on p.id=a.project_id
  where a.citation_id::text=p_item_id and a.kind='image'
  union all
  select a.project_id,p.profile_id,'page ' || page.source_page_number::text
  from public.project_pages page join public.project_attachments a on a.id=page.attachment_id
  join public.projects p on p.id=a.project_id
  where page.id::text=p_item_id and a.kind='document'
    and page.source_page_number<=public.attachment_page_count(a.metadata)
  union all
  select p.id,p.profile_id,'project'::text from public.projects p
  where 'project:'||p.id::text=p_item_id and public.resolve_citation_item(p_item_id,false) is not null;
$$;

-- An invoker entry point delegates to the guarded public metadata resolver.
create function public.resolve_public_project_id(p_project_id uuid)
returns text language sql stable security invoker set search_path='' as $$
  select public.resolve_citation_item('project:'||p_project_id::text,false)->>'id';
$$;
revoke all on function public.resolve_public_project_id(uuid) from public,anon,authenticated,service_role;
grant execute on function public.resolve_public_project_id(uuid) to anon,authenticated;

-- Existing creator derivation, owner/self/source restrictions and RLS remain.
create or replace function public.validate_citation_insert() returns trigger
language plpgsql security definer set search_path=public as $$
declare target record; project_creator uuid;
begin
  if left(new.cited_item_id,8)='project:' and coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'citation unavailable';
  end if;
  select * into target from public.citation_target(new.cited_item_id);
  select profile_id into project_creator from public.projects where id=new.citing_project_id;
  if target.project_id is null or project_creator is null then
    raise exception 'citation unavailable';
  end if;
  if not public.owns_profile(project_creator) or new.source<>'app' then
    raise exception 'citation unavailable';
  end if;
  if project_creator=target.creator_id or not public.is_citation_item_public(new.cited_item_id) then
    raise exception 'citation unavailable';
  end if;
  new.citing_creator_id:=project_creator;
  new.cited_creator_id:=target.creator_id;
  new.created_at:=now();
  return new;
end $$;

-- Apply the additional project-target privacy boundary to the citing side too.
-- Legacy page/image list/notification behavior is deliberately unchanged.
create or replace function public.public_cited_in(p_item_id text) returns jsonb
language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'created_at',c.created_at,
 'project',jsonb_build_object('id',p.id,'title',p.title,'creator',u.name,
 'profileId',u.id,'categoryId',p.category_id)) order by c.created_at desc,c.id),'[]'::jsonb)
 from public.citations c join public.projects p on p.id=c.citing_project_id
 join public.profiles u on u.id=p.profile_id where c.cited_item_id=p_item_id
 and public.is_citation_item_public(c.cited_item_id) and public.is_citation_project_public(p.id)
 and (left(c.cited_item_id,8)<>'project:' or (
    public.resolve_citation_item('project:'||c.citing_project_id::text,false) is not null
    and not exists (select 1 from public.direct_message_blocks blocked
      where (blocked.blocker_profile_id=c.citing_creator_id and blocked.blocked_profile_id=c.cited_creator_id)
         or (blocked.blocker_profile_id=c.cited_creator_id and blocked.blocked_profile_id=c.citing_creator_id))));
$$;

create or replace function public.public_profile_citations(p_profile_id uuid) returns jsonb
language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,
 'direction',case when c.citing_creator_id=$1 then 'outgoing' else 'incoming' end,
 'item_id',c.cited_item_id,'label',t.label,
 'other_creator_name',other.name,'other_creator_handle',other.handle,
 'other_project_id',op.id,'other_project_title',op.title,
 'other_profile_id',other.id,'other_category_id',op.category_id,
 'citing_project_title',cp.title,'created_at',c.created_at,'note',c.note)
 order by c.created_at desc,c.id),'[]'::jsonb)
 from public.citations c cross join lateral public.citation_target(c.cited_item_id) t
 join public.projects cp on cp.id=c.citing_project_id
 join public.projects target on target.id=t.project_id
 join public.profiles viewer on viewer.id=$1
 join public.profiles other on other.id=case when c.citing_creator_id=$1 then c.cited_creator_id else c.citing_creator_id end
 join public.projects op on op.id=case when c.citing_creator_id=$1 then target.id else cp.id end
 where not viewer.is_private and viewer.show_journey
 and ((c.citing_creator_id=$1 and viewer.show_outgoing_citations)
 or (c.cited_creator_id=$1 and viewer.show_incoming_citations))
 and public.is_citation_item_public(c.cited_item_id)
 and public.is_citation_project_public(cp.id)
 and (left(c.cited_item_id,8)<>'project:' or (
    public.resolve_citation_item('project:'||c.citing_project_id::text,false) is not null
    and not exists (select 1 from public.direct_message_blocks blocked
      where (blocked.blocker_profile_id=c.citing_creator_id and blocked.blocked_profile_id=c.cited_creator_id)
         or (blocked.blocker_profile_id=c.cited_creator_id and blocked.blocked_profile_id=c.citing_creator_id))));
$$;

create or replace function public.notify_visible_citation(p_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare citation public.citations; recipient uuid; actor text; cited_title text;
 citing_title text; target_label text; destination text;
begin
 select * into citation from public.citations where id=p_id;
 if not found or not public.is_citation_project_public(citation.citing_project_id)
   or not public.is_citation_item_public(citation.cited_item_id) then return; end if;
 if left(citation.cited_item_id,8)='project:' and (
   public.resolve_citation_item('project:'||citation.citing_project_id::text,false) is null
   or exists (select 1 from public.direct_message_blocks blocked
      where (blocked.blocker_profile_id=citation.citing_creator_id and blocked.blocked_profile_id=citation.cited_creator_id)
         or (blocked.blocker_profile_id=citation.cited_creator_id and blocked.blocked_profile_id=citation.citing_creator_id))) then return; end if;
 select account_id into recipient from public.profiles where id=citation.cited_creator_id;
 select name into actor from public.profiles where id=citation.citing_creator_id;
 select p.title,t.label into cited_title,target_label
 from public.citation_target(citation.cited_item_id) t join public.projects p on p.id=t.project_id;
 select title,'/p/'||profile_id::text||'/c/'||category_id::text||'/'||id::text
 into citing_title,destination from public.projects where id=citation.citing_project_id;
 insert into public.notifications(account_id,body,kind,citation_id,target_path,actor_profile_id)
 values(recipient,case when left(citation.cited_item_id,8)='project:'
   then actor||' cited "'||cited_title||'" in "'||citing_title||'".'
   else actor||' cited '||target_label||' of '||cited_title||' in "'||citing_title||'".' end,
 'citation',citation.id,destination,citation.citing_creator_id)
 on conflict(citation_id) do nothing;
end $$;

-- The citing-project FK already cascades. Namespaced cited projects need the
-- matching narrow cleanup; citation notification FKs retain their cascade.
create function public.cleanup_deleted_project_citations() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.citations where cited_item_id='project:'||old.id::text;
  return old;
end;
$$;
revoke all on function public.cleanup_deleted_project_citations() from public,anon,authenticated,service_role;
create trigger projects_cleanup_whole_citations after delete on public.projects
for each row execute function public.cleanup_deleted_project_citations();

notify pgrst, 'reload schema';
commit;
