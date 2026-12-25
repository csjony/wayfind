-- Two made-up people and their lists, for the demo and the tests.
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'alex@example.com'),
  ('22222222-2222-4222-8222-222222222222', 'sam@example.com')
on conflict do nothing;

insert into public.lists (owner, name, is_public) overriding system value values
  ('11111111-1111-4111-8111-111111111111', 'Quiet cafés to work from', false),
  ('11111111-1111-4111-8111-111111111111', 'Late-night pharmacies', true),
  ('22222222-2222-4222-8222-222222222222', 'Step-free places for Mum', false);
insert into public.list_places (list_id, place_id, note)
select l.id, p.id, null from public.lists l
cross join lateral (
  select id from public.places
  where category = case l.name when 'Quiet cafés to work from' then 'cafe'::place_category
                               when 'Late-night pharmacies' then 'pharmacy' else 'clinic' end
    and (l.name <> 'Late-night pharmacies' or public.is_open(hours, '2026-12-14 02:00+01'))
    and (l.name <> 'Step-free places for Mum' or accessible)
  order by id limit 4
) p;
