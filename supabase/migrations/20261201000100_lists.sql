-- Saved lists. Row-level security does the access control, so the browser can talk to the
-- database through Supabase's API and still only ever see what it may:
--   anyone can read public lists; only the owner reads a private one or changes any.

create table public.lists (
  id bigint generated always as identity primary key,
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);
create index lists_owner_idx on public.lists (owner);

create table public.list_places (
  list_id bigint not null references public.lists (id) on delete cascade,
  place_id bigint not null references public.places (id) on delete cascade,
  note text check (length(note) <= 280),
  added_at timestamptz not null default now(),
  primary key (list_id, place_id)
);

alter table public.lists enable row level security;
alter table public.list_places enable row level security;

create policy "read public lists or your own" on public.lists for select to anon, authenticated
  using (is_public or owner = (select auth.uid()));
create policy "create your own lists" on public.lists for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "change your own lists" on public.lists for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "delete your own lists" on public.lists for delete to authenticated
  using (owner = (select auth.uid()));

-- A list's places follow the list: readable when the list is, writable by its owner.
create policy "read places of lists you can read" on public.list_places for select to anon, authenticated
  using (exists (select 1 from public.lists l where l.id = list_id and (l.is_public or l.owner = (select auth.uid()))));
create policy "add to your own lists" on public.list_places for insert to authenticated
  with check (exists (select 1 from public.lists l where l.id = list_id and l.owner = (select auth.uid())));
create policy "change notes in your own lists" on public.list_places for update to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id and l.owner = (select auth.uid())))
  with check (exists (select 1 from public.lists l where l.id = list_id and l.owner = (select auth.uid())));
create policy "remove from your own lists" on public.list_places for delete to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id and l.owner = (select auth.uid())));

grant select on public.lists, public.list_places to anon;
grant select, insert, update, delete on public.lists, public.list_places to authenticated;
grant usage on all sequences in schema public to authenticated;

-- A list with its places and distances from a point, in one call.
create or replace function public.list_with_places(list bigint, lat double precision default null, lng double precision default null)
returns table (place_id bigint, name text, category place_category, note text, lat double precision, lng double precision, distance_m double precision)
language sql stable security invoker as $$
  select p.id, p.name, p.category, lp.note, st_y(p.geog::geometry), st_x(p.geog::geometry),
         case when list_with_places.lat is null then null
              else round(st_distance(p.geog, st_setsrid(st_makepoint(list_with_places.lng, list_with_places.lat), 4326)::geography)::numeric, 1)::double precision end
  from public.list_places lp join public.places p on p.id = lp.place_id
  where lp.list_id = list
  order by lp.added_at
$$;
grant execute on function public.list_with_places to anon, authenticated;
