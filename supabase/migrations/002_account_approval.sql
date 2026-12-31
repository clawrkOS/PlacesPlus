-- Account requests are separate from approved profiles. No applicant can elevate themselves.
begin;
alter table public.profiles add column username text unique check (username ~ '^[a-z][a-z0-9_]{2,23}$');
-- Supabase password auth uses an internal email-shaped identifier. This reserved
-- DNS suffix cannot receive email; reject all actual email addresses and renames.
create function public.enforce_places_username() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.email is null or new.email !~ '^[a-z][a-z0-9_]{2,23}@accounts[.]placesplus[.]invalid$' then
    raise exception 'PlacesPlus requires a username';
  end if;
  if tg_op='UPDATE' and new.email is distinct from old.email then
    raise exception 'Username is immutable';
  end if;
  return new;
end $$;
revoke all on function public.enforce_places_username() from public,anon,authenticated;
create trigger places_username_guard before insert or update of email on auth.users
for each row execute function public.enforce_places_username();
create table public.places_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.account_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  username text not null unique check (username ~ '^[a-z][a-z0-9_]{2,23}$'),
  requested_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending','approved','declined'))
);
alter table public.places_admins enable row level security;
alter table public.account_requests enable row level security;
revoke all on public.places_admins,public.account_requests from anon,authenticated;
grant select on public.account_requests to authenticated;
create function public.is_places_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.places_admins where user_id=(select auth.uid()));
$$;
revoke all on function public.is_places_admin() from public,anon;
grant execute on function public.is_places_admin() to authenticated;
create policy "own or admin requests" on public.account_requests for select to authenticated
  using (user_id=(select auth.uid()) or public.is_places_admin());
create function public.request_places_access(p_name text) returns text language plpgsql security definer set search_path='' as $$
declare applicant_username text; request_state text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select split_part(email,'@',1) into applicant_username from auth.users
    where id=auth.uid() and email ~ '^[a-z][a-z0-9_]{2,23}@accounts[.]placesplus[.]invalid$';
  if applicant_username is null then raise exception 'Valid username required'; end if;
  if public.is_places_member() then return 'approved'; end if;
  insert into public.account_requests(user_id,display_name,username)
    values(auth.uid(),left(trim(p_name),80),applicant_username)
    on conflict(user_id) do nothing;
  select state into request_state from public.account_requests where user_id=auth.uid();
  return request_state;
end $$;
revoke all on function public.request_places_access(text) from public,anon;
grant execute on function public.request_places_access(text) to authenticated;
create function public.review_places_access(p_user uuid,p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare applicant_name text; applicant_username text;
begin
  if not public.is_places_admin() then raise exception 'Admin required'; end if;
  select display_name,username into applicant_name,applicant_username from public.account_requests where user_id=p_user and state='pending' for update;
  if applicant_name is null then raise exception 'No pending request'; end if;
  if p_approve then
    insert into public.profiles(id,display_name,username) values (p_user,applicant_name,applicant_username) on conflict (id) do nothing;
  end if;
  update public.account_requests set state=case when p_approve then 'approved' else 'declined' end where user_id=p_user;
end $$;
revoke all on function public.review_places_access(uuid,boolean) from public,anon;
grant execute on function public.review_places_access(uuid,boolean) to authenticated;
commit;
-- Bootstrap exactly one owner after they personally create their username/password account:
-- insert into public.profiles(id,display_name,username) values ('OWNER_AUTH_UUID','Clawrk','clawrk');
-- insert into public.places_admins(user_id) values ('OWNER_AUTH_UUID');
