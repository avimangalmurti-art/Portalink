-- PENDING PROPOSAL ONLY. No hosted SQL or migration history has been changed.
-- Before any separately approved installation, verify the existing identity,
-- visibility and active-session helpers. Do not install/replace those helpers here.
-- Create the eventual migration with the Supabase CLI after this proposal is reviewed.
-- Reports are independent of messages. No conversation is created or restored.
begin;

create table public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_profile_id uuid references public.profiles(id) on delete set null,
  reported_profile_id uuid references public.profiles(id) on delete set null,
  request_id uuid not null,
  reason text not null check (
    reason = btrim(reason, E' \t\n\r\f')
    and char_length(reason) between 1 and 500
    and reason ~ '[^[:space:]]'
  ),
  status text not null default 'submitted' check (status = 'submitted'),
  created_at timestamptz not null default now(),
  constraint profile_reports_request_unique unique (reporter_profile_id, request_id),
  constraint profile_reports_not_self check (
    reporter_profile_id is null or reported_profile_id is null
    or reporter_profile_id <> reported_profile_id
  )
);

-- The request unique index also indexes the reporter FK. Keep target cleanup indexed.
create index profile_reports_reported_profile_idx
  on public.profile_reports(reported_profile_id) where reported_profile_id is not null;

alter table public.profile_reports enable row level security;
revoke all on table public.profile_reports from public, anon, authenticated;
grant select (id, reporter_profile_id, reported_profile_id, request_id, reason, status, created_at)
  on public.profile_reports to authenticated;
grant insert (reporter_profile_id, reported_profile_id, request_id, reason)
  on public.profile_reports to authenticated;

create policy profile_reports_read_own on public.profile_reports
for select to authenticated using (
  (select auth.uid()) is not null
  and coalesce((select auth.jwt())->>'role', '') = 'authenticated'
  and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false'
  and (select public.is_account_session_active())
  and reporter_profile_id = (select public.current_profile_id())
);

create policy profile_reports_submit_own on public.profile_reports
for insert to authenticated with check (
  (select auth.uid()) is not null
  and coalesce((select auth.jwt())->>'role', '') = 'authenticated'
  and coalesce((select auth.jwt())->>'is_anonymous', 'false') = 'false'
  and (select public.is_account_session_active())
  and reporter_profile_id = (select public.current_profile_id())
  and reported_profile_id is not null
  and reported_profile_id <> reporter_profile_id
  and public.can_view_profile(reported_profile_id)
);

create function public.submit_profile_report(
  p_reported_profile_id uuid, p_reason text, p_request_id uuid,
  p_expected_reporter_profile_id uuid
) returns table (id uuid, created_at timestamptz, status text)
language plpgsql security invoker set search_path = '' as $$
declare
  viewer uuid;
  clean_reason text;
  receipt public.profile_reports%rowtype;
begin
  if auth.uid() is null
    or coalesce(auth.jwt()->>'role', '') <> 'authenticated'
    or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false'
    or not public.is_account_session_active()
  then raise exception using errcode = '42501', message = 'Sign in to report a profile.';
  end if;
  viewer := public.current_profile_id();
  if viewer is null then
    raise exception using errcode = '42501', message = 'Create your profile before reporting.';
  end if;
  -- Bind an in-flight UI submission to its initiating profile. The expected
  -- actor is only a guard; the authenticated viewer remains the stored reporter.
  if p_expected_reporter_profile_id is null or p_expected_reporter_profile_id is distinct from viewer then
    raise exception using errcode = '42501', message = 'Your account changed. Try again from the current profile.';
  end if;
  clean_reason := btrim(p_reason, E' \t\n\r\f');
  if p_request_id is null or p_reported_profile_id is null or p_reported_profile_id = viewer
    or clean_reason is null or char_length(clean_reason) not between 1 and 500
    or clean_reason !~ '[^[:space:]]'
  then raise exception using errcode = '22023', message = 'Choose a profile and write a report reason of 1 to 500 characters.';
  end if;

  -- Return an existing accepted request even if its audience changed afterward.
  -- A deleted target becomes NULL, so its token cannot confirm a different target.
  select r.* into receipt from public.profile_reports r
    where r.reporter_profile_id = viewer and r.request_id = p_request_id;
  if not found then
    if not public.can_view_profile(p_reported_profile_id) then
      raise exception using errcode = '42501', message = 'This profile is not available to report.';
    end if;
    insert into public.profile_reports(reporter_profile_id, reported_profile_id, request_id, reason)
      values (viewer, p_reported_profile_id, p_request_id, clean_reason)
      on conflict (reporter_profile_id, request_id) do nothing
      returning * into receipt;
    if not found then
      select r.* into receipt from public.profile_reports r
        where r.reporter_profile_id = viewer and r.request_id = p_request_id;
      if not found then
        raise exception using errcode = '40001', message = 'The report could not be confirmed. Try again.';
      end if;
    end if;
  end if;
  if receipt.reported_profile_id is distinct from p_reported_profile_id
    or receipt.reason is distinct from clean_reason then
    raise exception using errcode = '22023', message = 'This request has already been used for another report.';
  end if;
  return query select receipt.id, receipt.created_at, receipt.status;
end;
$$;

revoke all on function public.submit_profile_report(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_profile_report(uuid, text, uuid, uuid) to authenticated;

-- Keep the submitted case/reason/receipt when a profile is deleted, with that
-- profile reference cleared. No identity snapshot, purge schedule, notification
-- or administrative review-status workflow is introduced by this proposal.
commit;
