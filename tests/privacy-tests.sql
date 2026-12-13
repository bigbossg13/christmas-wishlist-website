-- Privacy tests for supabase/schema.sql. Run with tests/run-privacy-tests.sh.
-- Each check stops the run with an error if a rule lets the wrong person in.
\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------ test helpers
create schema t;
grant usage on schema t to anon, authenticated, service_role;
create table t.passed (n serial, msg text);
grant insert on t.passed to anon, authenticated, service_role;
grant usage on sequence t.passed_n_seq to anon, authenticated, service_role;

-- check that a condition holds
create function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', msg; end if;
  insert into t.passed (msg) values (msg);
end $$;
-- check that a statement is refused with an error
create function t.refused(stmt text, msg text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    insert into t.passed (msg) values (msg || '  [' || sqlstate || ']');
    return;
  end;
  raise exception 'FAILED (was allowed): %', msg;
end $$;
-- check how many rows a statement changes (RLS hides rows silently)
create function t.changes(stmt text, expected int, msg text) returns void language plpgsql as $$
declare n int;
begin
  execute stmt; get diagnostics n = row_count;
  if n <> expected then raise exception 'FAILED: % (changed % rows, expected %)', msg, n, expected; end if;
  insert into t.passed (msg) values (msg);
end $$;
grant execute on all functions in schema t to anon, authenticated, service_role;

-- people
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.com'),
  ('b0000000-0000-0000-0000-000000000002', 'bob@example.com'),
  ('c0000000-0000-0000-0000-000000000003', 'carol@example.com'),
  ('d0000000-0000-0000-0000-000000000004', 'dave@example.com'),
  ('e0000000-0000-0000-0000-000000000005', 'eve@example.com');

\set alice '''a0000000-0000-0000-0000-000000000001'''
\set bob   '''b0000000-0000-0000-0000-000000000002'''
\set carol '''c0000000-0000-0000-0000-000000000003'''
\set dave  '''d0000000-0000-0000-0000-000000000004'''
\set eve   '''e0000000-0000-0000-0000-000000000005'''

-- switch who we are
\set as_alice 'reset role; select set_config(''request.jwt.claim.sub'', ''a0000000-0000-0000-0000-000000000001'', false); set role authenticated;'
\set as_bob   'reset role; select set_config(''request.jwt.claim.sub'', ''b0000000-0000-0000-0000-000000000002'', false); set role authenticated;'
\set as_carol 'reset role; select set_config(''request.jwt.claim.sub'', ''c0000000-0000-0000-0000-000000000003'', false); set role authenticated;'
\set as_dave  'reset role; select set_config(''request.jwt.claim.sub'', ''d0000000-0000-0000-0000-000000000004'', false); set role authenticated;'
\set as_eve   'reset role; select set_config(''request.jwt.claim.sub'', ''e0000000-0000-0000-0000-000000000005'', false); set role authenticated;'
\set as_anon  'reset role; select set_config(''request.jwt.claim.sub'', '''', false); set role anon;'
\o /dev/null

-- ------------------------------------------------------------ profiles
:as_alice
insert into public.profiles (id, username, display_name) values (:alice, 'alice', 'Alice');
select t.refused($$insert into public.profiles (id, username) values ('b0000000-0000-0000-0000-000000000002', 'fakebob')$$,
  'cannot create a profile for someone else');
select t.refused($$update public.profiles set id = 'e0000000-0000-0000-0000-000000000005'$$,
  'cannot change own profile id');
:as_bob
insert into public.profiles (id, username, display_name) values (:bob, 'bob', 'Bob');
select t.changes($$update public.profiles set display_name = 'hacked' where username = 'alice'$$, 0,
  'cannot edit someone else''s profile');
:as_carol
insert into public.profiles (id, username) values (:carol, 'carol');
:as_dave
insert into public.profiles (id, username) values (:dave, 'dave');
:as_eve
insert into public.profiles (id, username) values (:eve, 'eve');
select t.refused($$insert into public.profiles (id, username) values ('e0000000-0000-0000-0000-000000000005', 'Bad Name!')$$,
  'usernames must be simple lowercase');

-- ------------------------------------------------------------ alice's lists
:as_alice
insert into public.lists (year) values (2025), (2026);
insert into public.items (id, year, name, price, img_path) values
  ('11111111-0000-0000-0000-000000000001', 2026, 'Headphones', 199.99, 'a0000000-0000-0000-0000-000000000001/x.jpg'),
  ('11111111-0000-0000-0000-000000000002', 2026, 'Socks', 18, null),
  ('11111111-0000-0000-0000-000000000003', 2025, 'Old wish', 40, 'a0000000-0000-0000-0000-000000000001/old.jpg');
insert into storage.objects (bucket_id, name) values
  ('gift-pictures', 'a0000000-0000-0000-0000-000000000001/x.jpg'),
  ('gift-pictures', 'a0000000-0000-0000-0000-000000000001/old.jpg');
select t.ok((select count(*) from public.items) = 3, 'owner sees all of their own gifts');
select t.refused($$insert into public.items (owner, year, name) values ('b0000000-0000-0000-0000-000000000002', 2026, 'planted')$$,
  'cannot add a gift to someone else''s list');
select t.refused($$insert into public.items (year, name, url) values (2026, 'bad link', 'javascript:alert(1)')$$,
  'gift links must be https');
select t.refused($$insert into storage.objects (bucket_id, name) values ('gift-pictures', 'b0000000-0000-0000-0000-000000000002/planted.jpg')$$,
  'cannot upload into someone else''s picture folder');

-- ------------------------------------------------------------ signed-out visitors
:as_anon
select t.refused($$select * from public.items$$, 'signed-out visitors cannot read gifts');
select t.refused($$select * from public.profiles$$, 'signed-out visitors cannot read profiles');
select t.refused($$select * from public.find_profile('alice')$$, 'signed-out visitors cannot look up usernames');
select t.ok((select count(*) from storage.objects) = 0, 'signed-out visitors cannot read pictures');

-- ------------------------------------------------------------ strangers
:as_bob
select t.ok((select count(*) from public.items) = 0, 'stranger sees no gifts');
select t.ok((select count(*) from public.lists) = 0, 'stranger sees no lists');
select t.ok((select count(*) from public.profiles) = 1, 'nobody can browse other people''s profiles');
select t.ok((select count(*) from storage.objects) = 0, 'stranger cannot read pictures');
select t.ok((select count(*) from public.find_profile('alice')) = 1, 'exact username search finds a person');
select t.ok((select count(*) from public.find_profile('ali')) = 0, 'partial username search finds nobody');
select t.ok((select count(*) from public.find_profile('ALICE ')) = 1, 'search ignores case and spaces');
select t.ok(not exists (select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name ilike '%mail%'),
  'profiles hold no email addresses');
select t.changes($$update public.items set name = 'x'$$, 0, 'stranger cannot edit gifts');
select t.changes($$delete from public.items$$, 0, 'stranger cannot delete gifts');
select t.changes($$delete from storage.objects$$, 0, 'stranger cannot delete pictures');

-- ------------------------------------------------------------ requests
:as_bob
insert into public.access_requests (owner) values (:alice);
select t.refused($$insert into public.access_requests (owner, status) values ('a0000000-0000-0000-0000-000000000001', 'approved')$$,
  'cannot create an already-approved request');
select t.changes($$update public.access_requests set status = 'approved'$$, 0, 'requester cannot approve their own request');
select t.refused($$insert into public.grants (viewer, year) values ('b0000000-0000-0000-0000-000000000002', 2026)$$,
  'cannot grant yourself access');
select t.refused($$insert into public.access_requests (owner) values ('b0000000-0000-0000-0000-000000000002')$$,
  'cannot request your own list');
select t.ok((select count(*) from public.profiles where username = 'alice') = 1, 'requester sees the username of who they asked');
select t.ok((select count(*) from public.items) = 0, 'pending request shows no gifts');
:as_carol
insert into public.access_requests (owner) values (:alice);
:as_dave
insert into public.access_requests (owner) values (:alice);

:as_alice
select t.ok((select count(*) from public.access_requests) = 3, 'owner sees requests to them');
select t.ok((select count(*) from public.profiles) = 4, 'owner sees requesters'' usernames, nobody else''s');
select t.refused($$insert into public.grants (viewer, year) values ('b0000000-0000-0000-0000-000000000002', 2026)$$,
  'cannot grant before approving');
select t.refused($$insert into public.grants (viewer, year) values ('e0000000-0000-0000-0000-000000000005', 2026)$$,
  'cannot grant to someone who never asked');
update public.access_requests set status = 'approved' where requester = :bob;
insert into public.grants (viewer, year) values (:bob, 2026);
update public.access_requests set status = 'approved' where requester = :carol;
insert into public.grants (viewer, year) values (:carol, 2026);
update public.access_requests set status = 'declined' where requester = :dave;

:as_dave
select t.ok((select count(*) from public.items) = 0, 'declined person sees no gifts');
select t.changes($$delete from public.access_requests$$, 0, 'declined person cannot delete the decline to ask again');
select t.refused($$insert into public.access_requests (owner) values ('a0000000-0000-0000-0000-000000000001')$$,
  'declined person cannot ask again');

:as_eve
select t.ok((select count(*) from public.access_requests) = 0, 'outsiders cannot see others'' requests');
select t.ok((select count(*) from public.grants) = 0, 'outsiders cannot see who has access');

-- ------------------------------------------------------------ approved viewers
:as_bob
select t.ok((select count(*) from public.items) = 2, 'approved person sees only the years granted (2026: 2 gifts)');
select t.ok((select count(*) from public.items where year = 2025) = 0, 'approved person cannot see years not granted');
select t.ok((select count(*) from public.lists) = 0, 'approved person cannot read the owner''s list table');
select t.changes($$update public.items set price = 1$$, 0, 'approved person cannot edit gifts');
select t.changes($$delete from public.items$$, 0, 'approved person cannot delete gifts');
select t.changes($$delete from public.grants$$, 0, 'approved person cannot change who has access');
select t.ok((select count(*) from storage.objects where name like 'a0000000%/x.jpg') = 1, 'approved person sees pictures of visible gifts');
select t.ok((select count(*) from storage.objects where name like 'a0000000%/old.jpg') = 0, 'approved person cannot see pictures from other years');
select t.refused($$insert into public.items (year, name, img_path) values (2026, 'copycat', 'a0000000-0000-0000-0000-000000000001/x.jpg')$$,
  'cannot point your own gift at someone else''s picture');
insert into public.claims (item_id) values ('11111111-0000-0000-0000-000000000001');
select t.refused($$insert into public.claims (item_id) values ('11111111-0000-0000-0000-000000000003')$$,
  'cannot claim a gift you cannot see');
select t.refused($$insert into public.claims (item_id, claimer) values ('11111111-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000003')$$,
  'cannot claim in someone else''s name');

-- ------------------------------------------------------------ claims stay hidden from the owner
:as_alice
select t.ok((select count(*) from public.claims) = 0, 'owner cannot see claims on their gifts');
select t.refused($$insert into public.claims (item_id) values ('11111111-0000-0000-0000-000000000001')$$,
  'owner cannot claim own gift (no hint that it''s already claimed)');
select t.changes($$delete from public.claims$$, 0, 'owner cannot remove claims');

:as_carol
select t.ok((select count(*) from public.claims) = 1, 'other approved people see that a gift is claimed');
select t.ok((select count(*) from public.profiles where username = 'bob') = 0, 'other approved people cannot see who claimed it');
select t.changes($$delete from public.claims$$, 0, 'cannot unclaim someone else''s claim');
select t.refused($$insert into public.claims (item_id) values ('11111111-0000-0000-0000-000000000001')$$,
  'a gift can only be claimed once');

-- ------------------------------------------------------------ view-only links
:as_alice
insert into public.share_links (years) values ('{2026}');
select t.refused($$insert into public.share_links (years) values ('{2025}')$$, 'one view-only link per person');
:as_bob
select t.refused($$insert into public.share_links (token, years) values ('0000000000000000000000000000000000000000000000000000000000000000', '{2026}')$$,
  'nobody can choose their own (guessable) link code');
select t.refused($$insert into public.share_links (owner, years) values ('a0000000-0000-0000-0000-000000000001', '{2025}')$$,
  'cannot make a link for someone else''s list');
select t.ok((select count(*) from public.share_links) = 0, 'cannot see other people''s links');
select t.changes($$update public.share_links set years = '{2025,2026}'$$, 0, 'cannot change someone else''s link');
select t.changes($$delete from public.share_links$$, 0, 'cannot turn off someone else''s link');
select t.refused(format('select public.public_pictures(%L)', (select 'x')), 'signed-in users cannot look up picture files either');
reset role;
select token as alice_token from public.share_links where owner = :alice \gset
:as_anon
select t.refused($$select * from public.share_links$$, 'signed-out visitors cannot list links');
select t.ok(jsonb_array_length(public.public_list(:'alice_token') -> 'items') = 2, 'anyone with the link sees the chosen year');
select t.ok(not exists (select 1 from jsonb_array_elements(public.public_list(:'alice_token') -> 'items') e where (e ->> 'year')::int = 2025),
  'the link shows no other years');
select t.ok(public.public_list(:'alice_token') ->> 'owner' = 'Alice', 'the link shows the owner''s display name');
select t.ok(public.public_list(:'alice_token')::text !~* 'claim|example\.com|a0000000|b0000000|\.jpg'
  and public.public_list(:'alice_token')::text !~ '"alice"',
  'the link never shows claims, emails, user ids, usernames or picture files');
select t.ok((select count(*) from jsonb_array_elements(public.public_list(:'alice_token') -> 'items') e where (e ->> 'has_picture')::boolean) = 1,
  'the link says which gifts have pictures');
select t.refused(format('select public.public_pictures(%L)', :'alice_token'), 'link visitors cannot look up picture files');
select t.ok(public.public_list('not-a-code') is null, 'a wrong link shows nothing');
select t.ok(public.public_list(substr(:'alice_token', 1, 63) || '0') is null or :'alice_token' like '%0', 'an almost-right link shows nothing');
select t.ok(public.public_list(upper(:'alice_token')) is null, 'link codes must match exactly');
select t.refused($$select public.find_profile('alice')$$, 'link visitors still cannot look people up');
select t.ok((select count(*) from storage.objects) = 0, 'link visitors cannot read picture storage directly');
reset role; set role service_role;
select t.ok(public.public_pictures(:'alice_token') = jsonb_build_object('11111111-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001/x.jpg'),
  'the pictures helper gets only the pictures of the years the link shows');
select t.ok(public.public_pictures(repeat('0', 64)) = '{}'::jsonb, 'the pictures helper gets nothing for a wrong link');
:as_alice
update public.share_links set years = '{2025,2026}';
:as_anon
select t.ok(jsonb_array_length(public.public_list(:'alice_token') -> 'items') = 3, 'owner can change which years the link shows');
:as_alice
delete from public.share_links;
:as_anon
select t.ok(public.public_list(:'alice_token') is null, 'a turned-off link stops working immediately');
:as_alice
insert into public.share_links (years) values ('{2026}');
select t.ok((select token from public.share_links) <> :'alice_token', 'a new link gets a new code');
select t.ok((select token from public.share_links) ~ '^[0-9a-f]{64}$', 'link codes are 64 random characters');

-- ------------------------------------------------------------ taking access away
:as_alice
update public.access_requests set status = 'declined' where requester = :bob;
delete from public.access_requests where requester = :carol;
:as_bob
select t.ok((select count(*) from public.items) = 0, 'access ends when the owner changes an approval to declined');
select t.ok((select count(*) from storage.objects where name like 'a0000000%') = 0, 'pictures disappear with access');
:as_carol
select t.ok((select count(*) from public.items) = 0, 'access ends when the owner removes a person');
select t.ok((select count(*) from public.profiles where username = 'alice') = 0, 'removed person no longer sees the owner''s profile');

-- ------------------------------------------------------------ deleting an account
:as_anon
select t.refused($$select public.delete_my_account()$$, 'signed-out visitors cannot delete accounts');
:as_carol
select public.delete_my_account();
reset role;
select t.ok(not exists (select 1 from auth.users where email = 'carol@example.com'), 'deleting your account removes your login');
select t.ok(not exists (select 1 from public.profiles where username = 'carol'), 'deleting your account removes your profile');
select t.ok((select count(*) from public.profiles) = 4, 'deleting your account leaves everyone else alone');

\o
select format('%s privacy checks passed', count(*)) as result from t.passed;
