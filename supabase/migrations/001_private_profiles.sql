-- Run once in a new Supabase project. Disable public registration in Auth settings.
-- Provision each authorized account in Auth, then insert its UUID in profiles.
begin;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);
create table public.travel_data (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  data jsonb not null default '{"countries":{}}'::jsonb
    check (jsonb_typeof(data->'countries') = 'object'),
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
create table public.place_shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  payload jsonb not null check (jsonb_typeof(payload->'countries') = 'object'),
  created_at timestamptz not null default now(),
  check (recipient_id <> sender_id)
);
create index place_shares_recipient_idx on public.place_shares(recipient_id,created_at desc);
alter table public.profiles enable row level security;
alter table public.travel_data enable row level security;
alter table public.place_shares enable row level security;
create function public.is_places_member() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = (select auth.uid()));
$$;
revoke all on function public.is_places_member() from public;
grant execute on function public.is_places_member() to authenticated;
create policy "profiles visible to members" on public.profiles for select to authenticated using (public.is_places_member());
create policy "rename own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "read own data" on public.travel_data for select to authenticated using (owner_id = (select auth.uid()) and public.is_places_member());
create policy "read shares involving me" on public.place_shares for select to authenticated using (public.is_places_member() and ((select auth.uid()) in (sender_id,recipient_id)));
create policy "send only as self" on public.place_shares for insert to authenticated with check (public.is_places_member() and sender_id = (select auth.uid()));
create policy "remove own shares" on public.place_shares for delete to authenticated using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));
revoke all on public.profiles, public.travel_data, public.place_shares from anon,authenticated;
grant select, update(display_name) on public.profiles to authenticated;
grant select on public.travel_data to authenticated;
grant select, insert(sender_id,recipient_id,title,payload), delete on public.place_shares to authenticated;
-- Revision check prevents one device silently overwriting changes from another.
create function public.save_travel_data(p_data jsonb,p_revision bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare new_revision bigint;
begin
  if not public.is_places_member() then raise exception 'Not a PlacesPlus member'; end if;
  if jsonb_typeof(p_data->'countries') is distinct from 'object' then raise exception 'Invalid travel data'; end if;
  insert into public.travel_data(owner_id) values ((select auth.uid())) on conflict do nothing;
  update public.travel_data set data=p_data, revision=revision+1, updated_at=now()
    where owner_id=(select auth.uid()) and revision=p_revision returning revision into new_revision;
  if new_revision is null then raise exception 'SYNC_CONFLICT'; end if;
  return new_revision;
end $$;
revoke all on function public.save_travel_data(jsonb,bigint) from public;
grant execute on function public.save_travel_data(jsonb,bigint) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('place-photos','place-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy "read own or explicitly shared photos" on storage.objects for select to authenticated using (
  bucket_id='place-photos' and public.is_places_member() and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or exists (select 1 from public.place_shares s where s.recipient_id=(select auth.uid())
      and (storage.foldername(name))[1]=s.sender_id::text
      and jsonb_path_exists(s.payload,'$.countries.*.spots[*].photos[*] ? (@ == $path)',jsonb_build_object('path','places-photo:'||name)))
  )
);
create policy "upload own photos" on storage.objects for insert to authenticated with check (
  bucket_id='place-photos' and public.is_places_member() and (storage.foldername(name))[1]=(select auth.uid())::text
);
commit;
