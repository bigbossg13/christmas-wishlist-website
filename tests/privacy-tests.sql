-- Privacy tests for supabase/schema.sql. Run with tests/run-privacy-tests.sh.
-- Each check stops the run with an error if a rule lets the wrong person in.
\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------ test helpers
create schema t;
grant usage on schema t to anon, authenticated;
create table t.passed (n serial, msg text);
grant insert on t.passed to anon, authenticated;
grant usage on sequence t.passed_n_seq to anon, authenticated;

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
grant execute on all functions in schema t to anon, authenticated;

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
