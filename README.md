<div align="center">

# Wayfind

**What's open within a walk: nearby search, opening hours, density and clusters computed in PostGIS, saved lists protected by row-level security. Supabase for the database and auth, Next.js on Vercel.**

<p><a href="https://csjony.github.io/wayfind/"><img alt="Live demo" src="https://img.shields.io/badge/Map-see%20it%20run-0f766e?style=for-the-badge"></a></p>

<p><a href="https://github.com/csjony/wayfind/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/csjony/wayfind/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/csjony/wayfind/actions/workflows/pages.yml"><img alt="Demo site build" src="https://github.com/csjony/wayfind/actions/workflows/pages.yml/badge.svg"></a><br>
<img alt="PostGIS" src="https://img.shields.io/badge/PostGIS-336791?style=flat-square&logo=postgresql&logoColor=white">
<img alt="Supabase" src="https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=white">
<img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white">
<img alt="Vercel" src="https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="MapLibre" src="https://img.shields.io/badge/MapLibre-396CB2?style=flat-square&logo=maplibre&logoColor=white">
<img alt="pgTAP" src="https://img.shields.io/badge/pgTAP-555555?style=flat-square">
<img alt="license MIT" src="https://img.shields.io/badge/license%20MIT-64748b?style=flat-square"></p>

</div>

> Portfolio project, built with AI-assisted engineering. The 900 places in central Madrid are made up; the basemap is OpenStreetMap.

![Wayfind walkthrough: pharmacies open on a Monday afternoon near Sol, cafés open on Sunday, a density map, DBSCAN clusters, lists by user and the query plan](docs/walkthrough.gif)

Pick what you need (a pharmacy, a café to work from, a charger), when you need it and how far you'll walk, and Wayfind lists what's open, nearest first, with walking time and step-free access. Every answer comes from a SQL function in PostGIS, called from the browser through Supabase; saved lists are private or public, and PostgreSQL's row-level security, not the app, decides who sees and changes what.

The [demo](https://csjony.github.io/wayfind/) runs PostgreSQL with PostGIS in your browser (PGlite with its PostGIS build, about 45 MB on the first visit and cached after), built from the same migrations and seed as production, with Supabase's roles and `auth.uid()` reproduced so the security policies behave the same. Switch between two made-up people on the Lists tab, try saving to someone else's list, and open the Queries tab to see each query and its plan.

## For reviewers

**What it shows, in 30 seconds**

- PostGIS used properly: `geography` points for distances in metres, a GiST index behind the radius filter (`ST_DWithin`), nearest first (`<->`), opening hours checked in the city's own time zone and past midnight, densities and clusters measured in Madrid's own metric grid rather than Web Mercator, hexagon-grid density (`ST_HexagonGrid`), DBSCAN clusters and vector tiles made in the database (`ST_AsMVT`).
- Supabase the way it's meant to be used: the browser holds only the public anon key, PostGIS stays out of the public API in its own schema, and security lives in policies on the tables, tested with pgTAP on the real Supabase stack in CI.
- One codebase, two deployments: the Next.js app on Vercel with a tile route cached at the edge, and a static export for GitHub Pages where the database runs in WebAssembly.
- The same test suite runs on PostgreSQL 17 with PostGIS and on PGlite, so the demo can't quietly drift from production.

**Code worth reading**

| File | Why |
| --- | --- |
| [`supabase/migrations/20261201000000_places.sql`](supabase/migrations/20261201000000_places.sql) | The schema, indexes and spatial functions the app calls |
| [`supabase/migrations/20261201000100_lists.sql`](supabase/migrations/20261201000100_lists.sql) | Lists and their row-level security policies |
| [`supabase/tests/rls.test.sql`](supabase/tests/rls.test.sql) | pgTAP tests of the policies, run by `supabase test db` |
| [`test/db.test.ts`](test/db.test.ts) | The functions and policies, tested on PostGIS and on PGlite |
| [`lib/demo-db.ts`](lib/demo-db.ts) | PGlite in the browser, running each query as Supabase's `anon` or `authenticated` role |
| [`app/api/tiles/[z]/[x]/[y]/route.ts`](app/api/tiles/%5Bz%5D/%5Bx%5D/%5By%5D/route.ts) | Vector tiles from PostGIS, cached at Vercel's edge |
| [`next.config.ts`](next.config.ts) | The two builds from one codebase |

## The database

| Function | Does | PostGIS |
| --- | --- | --- |
| `nearby_places(lat, lng, radius_m, categories, open_at, only_accessible)` | Places within a radius, nearest first, with distance, walking minutes and whether they're open | `ST_DWithin` on a GiST index, `<->` |
| `is_open(hours, at)` | Opening hours as JSON, split hours, nights past twelve and 24-hour places, in Europe/Madrid time | |
| `places_in_view(min_lng, min_lat, max_lng, max_lat, …)` | Everything in a bounding box | `&&` with `ST_MakeEnvelope` |
| `places_mvt(z, x, y, categories)` | A Mapbox Vector Tile of places | `ST_TileEnvelope`, `ST_AsMVTGeom`, `ST_AsMVT` |
| `place_density(side_m, categories)` | Places per km² on a hexagon grid, sides in real metres | `ST_HexagonGrid` |
| `place_clusters(category, eps_m, min_points)` | Groups of nearby places, with a hull around each | `ST_ClusterDBSCAN`, `ST_ConvexHull` |
| `list_with_places(list, lat, lng)` | A list's places with distances, as the caller (`security invoker`) | |

The radius search's plan, from the app's Queries tab:

```
Limit
  ->  Sort  (Sort Key: (p.geog <-> origin))
        ->  Bitmap Heap Scan on places p
              Filter: st_dwithin(geog, origin, 600)
              ->  Bitmap Index Scan on places_geog_idx
                    Index Cond: (geog && _st_expand(origin, 600))
```

### Who sees what

| | Anonymous | Signed in |
| --- | --- | --- |
| Places | read | read |
| Public lists and their places | read | read |
| Your own lists | | read, create, change, delete |
| Someone else's private list | | nothing, not even that it exists |
| Adding to someone else's public list | | refused by the database |

Policies use `(select auth.uid())`, so PostgreSQL evaluates it once per query rather than per row, and an `owner` column defaults to `auth.uid()` with a check that it matches, so nobody can create a list in someone else's name.

## Run it

With the Supabase CLI and Docker:

```bash
supabase start            # Postgres with PostGIS, Auth and the API, locally
supabase db reset         # migrations + seed
supabase test db          # the pgTAP tests
cp .env.example .env.local   # paste the local URL and anon key from `supabase status`
npm ci && npm run dev
```

Deploy: `supabase link` and `supabase db push` for the database, then import the repository in Vercel with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Sign-in is by emailed link (Supabase Auth); add your app's full address to the allowed redirect URLs, not a wildcard like `https://*.vercel.app`, which would let anyone with a Vercel account catch a sign-in link.

The demo build on your machine: `npm run demo-db && npm run build:static`, then serve `out/`.

## Tests

```bash
npm test                                                # on PGlite
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test   # and on PostgreSQL with PostGIS
supabase test db                                        # pgTAP on the Supabase stack
```

They check the seed is identical on both engines, radius and ordering, opening hours across split hours, Sundays, nights past twelve and time zones, a hexagon's real size, that the radius search uses the GiST index, density and clusters, and the list policies from the anonymous, owner's and other person's side, including someone trying to create a list in another person's name. CI runs all three, plus both builds.

## Layout

```
supabase/
  migrations/   schema, functions, policies
  seed.sql      900 made-up places, generated deterministically in SQL
  tests/        pgTAP tests for `supabase test db`
  demo/         Supabase's roles and auth.uid() for plain Postgres and PGlite, and two made-up users
app/            Next.js: the page and the tile route
components/     the map and panel (MapLibre)
lib/            the database clients: Supabase, and PGlite for the demo
scripts/        builds the demo database snapshot
```

## What I'd add next

- Walking time along streets instead of straight-line distance, with pgRouting over OpenStreetMap footpaths
- Isochrones ("everything within 10 minutes") drawn from that network
- Realtime: Supabase's change feed so a shared list updates for everyone looking at it
- Place data from OpenStreetMap with its opening-hours syntax, refreshed by a scheduled Edge Function
