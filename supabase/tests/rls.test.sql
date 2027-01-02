-- pgTAP tests run by `supabase test db` against the real Supabase stack (its auth schema,
-- auth.uid() and roles), after `supabase db reset` has applied the migrations and seed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'alex@example.com'),
  ('22222222-2222-4222-8222-222222222222', 'sam@example.com');
insert into public.lists (owner, name, is_public) values
  ('11111111-1111-4111-8111-111111111111', 'Alex private', false),
  ('11111111-1111-4111-8111-111111111111', 'Alex public', true);
insert into public.list_places (list_id, place_id)
  select l.id, 1 from public.lists l where l.name = 'Alex private';

select is((select count(*)::int from public.places), 900, 'the seed made 900 places');
select ok((select count(*) from public.nearby_places(40.4168, -3.7038, 600)) > 10, 'nearby_places finds places around Sol');

set local role anon;
select results_eq('select name from public.lists', $$values ('Alex public')$$, 'anon sees public lists only');
select throws_ok($$insert into public.lists (name) values ('x')$$, '42501', null, 'anon cannot create lists');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select results_eq('select name from public.lists', $$values ('Alex public')$$, 'Sam sees public lists, not Alex''s private one');
select is_empty($$select 1 from public.list_places lp join public.lists l on l.id = lp.list_id where l.name = 'Alex private'$$, 'Sam cannot read the places in Alex''s private list');
select throws_ok($$insert into public.list_places (list_id, place_id) select id, 2 from public.lists where name = 'Alex public'$$, '42501', null, 'Sam cannot add to Alex''s public list');
select lives_ok($$insert into public.lists (name) values ('Sam list')$$, 'Sam can create a list');
select is((select owner from public.lists where name = 'Sam list'), '22222222-2222-4222-8222-222222222222'::uuid, 'a new list belongs to whoever made it');

select is_empty($$update public.list_places lp set note = 'x' from public.lists l where l.id = lp.list_id and l.name = 'Alex public' returning 1$$, 'Sam cannot change notes in Alex''s list');
select throws_ok($$insert into public.places (name, category, address, geog) values ('x', 'cafe', 'x', 'POINT(0 0)')$$, '42501', null, 'nobody adds places through the API');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'st\_%'), 0, 'PostGIS is not part of the API');

select * from finish();
rollback;
