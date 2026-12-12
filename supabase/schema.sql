-- Christmas wishlist: tables, privacy rules and picture storage for Supabase.
-- Run once: Supabase dashboard > SQL Editor > New query > paste this file > Run.
--
-- Privacy model (enforced here in the database, not just in the web page):
--   * Everything is private by default. Signed-out visitors can read nothing.
--   * Your gifts are visible to you, and to people you approved, only for the
--     years you picked for each of them.
--   * Nobody can browse the list of users. You find someone by typing their
--     exact username, and you only learn their username and display name.
--   * Email addresses are never exposed to other users.
--   * Claims ("I'm getting this") are visible to the people who can see the gift,
--     but never to the gift's owner, so surprises stay surprises.
--   * Pictures sit in a private bucket. A picture can be read only by someone
--     who can see the gift it belongs to.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null default '' check (char_length(display_name) <= 40),
  created_at timestamptz not null default now()
);

-- A year's list. Needed so an empty year (just started) still shows up.
create table public.lists (
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  year int not null check (year between 1990 and 2200),
  primary key (owner, year)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  year int not null check (year between 1990 and 2200),
  name text not null check (char_length(name) between 1 and 140),
  price numeric(10, 2) check (price >= 0),
  category text not null default 'Other' check (char_length(category) between 1 and 40),
  url text check (url is null or (url ~ '^https://[^\s<>"'']+$' and char_length(url) <= 2000)),
  img_path text check (img_path is null or char_length(img_path) <= 200),
  notes text not null default '' check (char_length(notes) <= 400),
  priority smallint not null default 2 check (priority between 1 and 3),
  got boolean not null default false,
  created_at timestamptz not null default now(),
  -- A gift's picture must be in its owner's own folder, so nobody can point
  -- their gift at someone else's picture to keep seeing it.
  check (img_path is null or img_path like owner::text || '/%')
);
create index items_owner_year on public.items (owner, year);
create index items_img_path on public.items (img_path);

-- "Can I see your wishlist?" One row per (requester, owner) pair.
-- A declined request stays, so the same person can't keep re-asking.
create table public.access_requests (
  requester uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  owner uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  primary key (requester, owner),
  check (requester <> owner)
);
create index access_requests_owner on public.access_requests (owner);

-- Which of the owner's years each approved person may see.
create table public.grants (
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  viewer uuid not null references public.profiles (id) on delete cascade,
  year int not null check (year between 1990 and 2200),
  primary key (owner, viewer, year),
  check (owner <> viewer)
);
create index grants_viewer on public.grants (viewer);

-- "I'm getting this." At most one claim per gift.
create table public.claims (
  item_id uuid primary key references public.items (id) on delete cascade,
  claimer uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- base privileges
-- Signed-out visitors (anon) get nothing at all. Signed-in users get only
-- the columns they need; the row-level rules below decide which rows.

revoke all on public.profiles, public.lists, public.items, public.access_requests,
  public.grants, public.claims from anon, authenticated;

grant select on public.profiles to authenticated;
grant insert (id, username, display_name), update (username, display_name) on public.profiles to authenticated;
grant select, insert, delete on public.lists to authenticated;
grant select, delete on public.items to authenticated;
grant insert (id, year, name, price, category, url, img_path, notes, priority, got),
  update (year, name, price, category, url, img_path, notes, priority, got) on public.items to authenticated;
grant select, delete on public.access_requests to authenticated;
grant insert (owner), update (status) on public.access_requests to authenticated;
grant select, delete on public.grants to authenticated;
grant insert (viewer, year) on public.grants to authenticated;
grant select, delete on public.claims to authenticated;
grant insert (item_id) on public.claims to authenticated;

alter table public.profiles enable row level security;
alter table public.lists enable row level security;
alter table public.items enable row level security;
alter table public.access_requests enable row level security;
alter table public.grants enable row level security;
alter table public.claims enable row level security;

-- ---------------------------------------------------------------- row rules

-- profiles: yourself, plus people you have a request with (either direction).
create policy "read own and connected profiles" on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.access_requests r
      where (r.requester = auth.uid() and r.owner = profiles.id)
         or (r.owner = auth.uid() and r.requester = profiles.id)
    )
  );
create policy "create own profile" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- lists: only the owner.
create policy "owner reads lists" on public.lists for select to authenticated using (owner = auth.uid());
create policy "owner adds lists" on public.lists for insert to authenticated with check (owner = auth.uid());
create policy "owner removes lists" on public.lists for delete to authenticated using (owner = auth.uid());

-- items: the owner does everything; approved people read the years granted to them.
create policy "owner reads items" on public.items for select to authenticated using (owner = auth.uid());
create policy "approved people read granted years" on public.items for select to authenticated
  using (
    exists (
      select 1 from public.grants g
      where g.owner = items.owner and g.viewer = auth.uid() and g.year = items.year
    )
  );
create policy "owner adds items" on public.items for insert to authenticated with check (owner = auth.uid());
create policy "owner edits items" on public.items for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy "owner deletes items" on public.items for delete to authenticated using (owner = auth.uid());

-- access_requests: both people involved can see it; only the requester creates it
-- (always as pending); only the owner approves or declines; the requester can
-- withdraw a request that is still pending; the owner can delete it.
create policy "involved people read requests" on public.access_requests for select to authenticated
  using (requester = auth.uid() or owner = auth.uid());
create policy "ask for access" on public.access_requests for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy "owner answers requests" on public.access_requests for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy "withdraw or remove requests" on public.access_requests for delete to authenticated
  using (owner = auth.uid() or (requester = auth.uid() and status = 'pending'));

-- grants: owner and viewer can see them; the owner grants only to someone whose
-- request they approved, and can take a grant away at any time.
create policy "involved people read grants" on public.grants for select to authenticated
  using (owner = auth.uid() or viewer = auth.uid());
create policy "owner grants approved people" on public.grants for insert to authenticated
  with check (
    owner = auth.uid()
    and exists (
      select 1 from public.access_requests r
      where r.owner = auth.uid() and r.requester = grants.viewer and r.status = 'approved'
    )
  );
create policy "owner removes grants" on public.grants for delete to authenticated using (owner = auth.uid());

-- claims: readable by whoever can see the gift, EXCEPT its owner.
-- The items lookup below is itself filtered by the items rules above.
create policy "viewers read claims, owner never" on public.claims for select to authenticated
  using (
    claimer = auth.uid()
    or exists (select 1 from public.items i where i.id = claims.item_id and i.owner <> auth.uid())
  );
create policy "viewers claim visible gifts" on public.claims for insert to authenticated
  with check (
    claimer = auth.uid()
    and exists (select 1 from public.items i where i.id = claims.item_id and i.owner <> auth.uid())
  );
create policy "claimer can unclaim" on public.claims for delete to authenticated using (claimer = auth.uid());

-- ---------------------------------------------------------------- safety nets

-- If an approval is withdrawn (status changed or request deleted), take away
-- every year that person could see, so access can't linger by accident.
create function public.revoke_grants_on_request_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.status <> 'approved' then
    delete from public.grants g where g.owner = old.owner and g.viewer = old.requester;
  end if;
  return coalesce(new, old);
end $$;
create trigger request_change_revokes_grants
  after update of status or delete on public.access_requests
  for each row execute function public.revoke_grants_on_request_change();

-- Find someone by their exact username (no browsing or partial matches).
create function public.find_profile(p_username text)
returns table (id uuid, username text, display_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where auth.uid() is not null and p.username = lower(trim(p_username));
$$;
revoke execute on function public.find_profile(text) from public, anon;
grant execute on function public.find_profile(text) to authenticated;

-- Delete your own account and everything in it. (The page removes your
-- pictures from storage first, then calls this.)
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

revoke execute on function public.revoke_grants_on_request_change() from public, anon, authenticated;

-- ---------------------------------------------------------------- pictures

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gift-pictures', 'gift-pictures', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Files live at <your user id>/<random name>.jpg. You can only write in your own folder.
create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'gift-pictures' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "replace in own folder" on storage.objects for update to authenticated
  using (bucket_id = 'gift-pictures' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'gift-pictures' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete from own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'gift-pictures' and (storage.foldername(name))[1] = auth.uid()::text);
-- Read: your own files, or the picture of a gift you're allowed to see.
create policy "read pictures of visible gifts" on storage.objects for select to authenticated
  using (
    bucket_id = 'gift-pictures'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.items i where i.img_path = objects.name)
    )
  );
