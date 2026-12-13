-- Update 1: view-only links.
-- Lets you share a secret link that shows chosen years of your wishlist to
-- anyone who has it, without signing in. Run once, after schema.sql:
-- Supabase dashboard > SQL Editor > New query > paste this file > Run.
--
-- Privacy:
--   * Off until you create a link. One link per person; turn it off or
--     replace it at any time and the old link stops working immediately.
--   * The link's code is 64 random hex characters (two random UUIDs), made by
--     the database. Nobody can choose a short or guessable one.
--   * Visitors can only fetch the list for an exact, existing code. They can't
--     list links, browse people, or see other years.
--   * The list shown through a link never includes claims ("I'm getting
--     this"), so even the owner can't spoil surprises by opening their own
--     link signed out. No emails, user ids, usernames or picture file names
--     are included either, only the display name (or username if no display
--     name is set).
--   * Pictures stay in the private bucket. The public-pictures helper (an Edge
--     Function) asks public_pictures() which pictures a link may show, and
--     hands out picture links that expire after an hour. Only that helper can
--     call public_pictures(); visitors can't.

create table public.share_links (
  owner uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  token text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    check (token ~ '^[0-9a-f]{64}$'),
  years int[] not null check (cardinality(years) between 1 and 50),
  created_at timestamptz not null default now()
);

revoke all on public.share_links from anon, authenticated;
grant select, delete on public.share_links to authenticated;
grant insert (years), update (years) on public.share_links to authenticated;
alter table public.share_links enable row level security;

create policy "owner reads own link" on public.share_links for select to authenticated using (owner = auth.uid());
create policy "owner creates own link" on public.share_links for insert to authenticated with check (owner = auth.uid());
create policy "owner changes own link" on public.share_links for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy "owner turns off own link" on public.share_links for delete to authenticated using (owner = auth.uid());

-- What a link shows. Returns null for a code that doesn't exist (or was turned off).
create function public.public_list(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', coalesce(nullif(p.display_name, ''), p.username),
    'years', to_jsonb(l.years),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'year', i.year, 'name', i.name, 'price', i.price, 'category', i.category,
        'url', i.url, 'has_picture', i.img_path is not null, 'notes', i.notes, 'priority', i.priority,
        'got', i.got, 'created_at', i.created_at) order by i.created_at)
      from public.items i
      where i.owner = l.owner and i.year = any (l.years)
    ), '[]'::jsonb))
  from public.share_links l
  join public.profiles p on p.id = l.owner
  where p_token ~ '^[0-9a-f]{64}$' and l.token = p_token;
$$;
revoke execute on function public.public_list(text) from public;
grant execute on function public.public_list(text) to anon, authenticated;

-- Which pictures a link may show: {gift id: picture file}. For the
-- public-pictures Edge Function only (it runs with the service role).
create function public.public_pictures(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.id, i.img_path), '{}'::jsonb)
  from public.share_links l
  join public.items i on i.owner = l.owner and i.year = any (l.years)
  where p_token ~ '^[0-9a-f]{64}$' and l.token = p_token and i.img_path is not null;
$$;
revoke execute on function public.public_pictures(text) from public, anon, authenticated;
grant execute on function public.public_pictures(text) to service_role;
