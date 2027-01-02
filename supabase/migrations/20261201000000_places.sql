-- Places, opening hours and the spatial queries the app calls as RPCs.
-- Points are stored as geography(Point, 4326) so distances are in metres on the spheroid;
-- a GiST index serves both radius filters (ST_DWithin) and nearest-first ordering (<->).

-- Supabase's own schema for extensions: in "public", PostGIS's tables and 700 functions would be
-- part of the API that anyone can call.
create extension if not exists postgis with schema extensions;

create type place_category as enum ('cafe', 'pharmacy', 'grocery', 'clinic', 'library', 'ev_charger', 'bike_dock');

create table public.places (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 120),
  category place_category not null,
  address text not null,
  geog geography(Point, 4326) not null,
  -- {"mon": [["08:00","20:00"]], ...}; a day with no key is closed. Times are Europe/Madrid.
  -- A span that ends before it starts runs past midnight: {"fri": [["20:00","02:30"]]}.
  hours jsonb not null default '{}',
  accessible boolean not null default false,
  created_at timestamptz not null default now()
);
create index places_geog_idx on public.places using gist (geog);
create index places_category_idx on public.places (category);
-- The tile function works in Web Mercator; an expression index saves reprojecting per query.
create index places_merc_idx on public.places using gist (st_transform(geog::geometry, 3857));

-- Open at a given moment, in the city's own time zone.
create or replace function public.is_open(hours jsonb, at timestamptz default now())
returns boolean language sql stable parallel safe as $$
  with here as (select at at time zone 'Europe/Madrid' t)
  select exists (
    select 1 from here, jsonb_array_elements(hours -> lower(to_char(t, 'Dy'))) span
    where t::time >= (span ->> 0)::time
      and (t::time < (span ->> 1)::time or (span ->> 1)::time <= (span ->> 0)::time)
  ) or exists (
    -- Still open from the evening before.
    select 1 from here, jsonb_array_elements(hours -> lower(to_char(t - interval '1 day', 'Dy'))) span
    where (span ->> 1)::time <= (span ->> 0)::time and t::time < (span ->> 1)::time
  )
$$;

-- Nearest places to a point, within a radius, nearest first.
create or replace function public.nearby_places(
  lat double precision, lng double precision,
  radius_m double precision default 1000,
  categories place_category[] default null,
  open_at timestamptz default null,
  only_accessible boolean default false,
  max_results int default 50
)
returns table (id bigint, name text, category place_category, address text, lat double precision, lng double precision,
               distance_m double precision, walk_min int, open_now boolean, accessible boolean)
language sql stable parallel safe as $$
  with origin as (select st_setsrid(st_makepoint(lng, lat), 4326)::geography g)
  select p.id, p.name, p.category, p.address, st_y(p.geog::geometry), st_x(p.geog::geometry),
         round(st_distance(p.geog, o.g)::numeric, 1)::double precision,
         -- 80 m a minute is an unhurried walk; straight-line, so a lower bound.
         ceil(st_distance(p.geog, o.g) / 80)::int,
         public.is_open(p.hours, coalesce(open_at, now())),
         p.accessible
  from public.places p, origin o
  where st_dwithin(p.geog, o.g, least(radius_m, 5000))
    and (categories is null or p.category = any(categories))
    and (open_at is null or public.is_open(p.hours, open_at))
    and (not only_accessible or p.accessible)
  order by p.geog <-> o.g
  limit least(max_results, 200)
$$;

-- Everything in the map's current view, for list views; the map itself uses tiles.
create or replace function public.places_in_view(
  min_lng double precision, min_lat double precision, max_lng double precision, max_lat double precision,
  categories place_category[] default null, max_results int default 500
)
returns table (id bigint, name text, category place_category, lat double precision, lng double precision)
language sql stable parallel safe as $$
  select p.id, p.name, p.category, st_y(p.geog::geometry), st_x(p.geog::geometry)
  from public.places p
  -- A box 180 degrees wide or more has no single geodesic shape (PostGIS refuses it as
  -- antipodal), so the whole-world view skips the box and keeps the other filters.
  where (max_lng - min_lng >= 180 or p.geog && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography)
    and (categories is null or p.category = any(categories))
  limit least(max_results, 2000)
$$;

-- A Mapbox Vector Tile of places for z/x/y, made in the database: the map asks for tiles
-- the way it asks for basemap tiles, and only the visible ones are ever sent.
create or replace function public.places_mvt(z int, x int, y int, categories place_category[] default null)
returns bytea language sql stable parallel safe as $$
  with bounds as (select st_tileenvelope(z, x, y) env),
  feats as (
    select p.id, p.name, p.category::text as category, p.accessible,
           st_asmvtgeom(st_transform(p.geog::geometry, 3857), b.env, 4096, 64, true) geom
    from public.places p, bounds b
    where st_transform(p.geog::geometry, 3857) && st_expand(b.env, (st_xmax(b.env) - st_xmin(b.env)) * 64 / 4096)
      and (categories is null or p.category = any(categories))
  )
  select coalesce((select st_asmvt(feats, 'places', 4096, 'geom') from feats where geom is not null), ''::bytea)
$$;

-- The next two measure on the ground, in UTM zone 30N (EPSG:25830), Madrid's own grid. In Web
-- Mercator, the map's projection, a metre at this latitude is 76 cm and areas come out 1.7 times too big.

-- Density on a hexagon grid (cells of side_m metres), for the heat view: places per square km.
create or replace function public.place_density(side_m double precision default 400, categories place_category[] default null)
returns table (geojson jsonb, places int, per_km2 double precision)
language sql stable parallel safe as $$
  with pts as (
    select st_transform(geog::geometry, 25830) g from public.places
    where categories is null or category = any(categories)
  ),
  grid as (
    select h.geom from st_hexagongrid(side_m, st_setsrid((select st_extent(g) from pts)::geometry, 25830)) h
  )
  select st_asgeojson(st_transform(grid.geom, 4326))::jsonb, count(pts.g)::int,
         round((count(pts.g) / (st_area(grid.geom) / 1e6))::numeric, 1)::double precision
  from grid join pts on st_intersects(grid.geom, pts.g)
  group by grid.geom
$$;

-- Clusters of a category: places within eps_m of each other, at least min_points together.
create or replace function public.place_clusters(category place_category, eps_m double precision default 150, min_points int default 4)
returns table (cluster int, places int, lat double precision, lng double precision, hull jsonb)
language sql stable parallel safe as $$
  with c as (
    select st_clusterdbscan(st_transform(geog::geometry, 25830), eps => eps_m, minpoints => min_points) over () cid,
           st_transform(geog::geometry, 25830) g
    from public.places p where p.category = place_clusters.category
  )
  select cid, count(*)::int, st_y(st_transform(st_centroid(st_collect(g)), 4326)), st_x(st_transform(st_centroid(st_collect(g)), 4326)),
         st_asgeojson(st_transform(st_buffer(st_convexhull(st_collect(g)), 40), 4326))::jsonb
  from c where cid is not null group by cid order by count(*) desc
$$;

alter table public.places enable row level security;
create policy "places are public" on public.places for select to anon, authenticated using (true);
grant select on public.places to anon, authenticated;
grant execute on function public.nearby_places, public.places_in_view, public.places_mvt, public.place_density, public.place_clusters, public.is_open to anon, authenticated;
