// The SQL functions and row-level security, tested twice: on PGlite (the demo's database,
// through the app's own demo client) and, when TEST_DATABASE_URL is set, on PostgreSQL with
// PostGIS (CI uses the postgis/postgis image) through `pg`, running as Supabase's roles.

import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoDb } from "../lib/demo-db";
import type { Db } from "../lib/types";

const SOL = { lat: 40.4168, lng: -3.7038 };
const ALEX = "11111111-1111-4111-8111-111111111111";
const SAM = "22222222-2222-4222-8222-222222222222";
const MON_1530 = "2026-12-14T15:30:00+01:00";

type Run = (as: string | null, sql: string, params?: unknown[]) => Promise<any[]>;

async function pgliteRun(): Promise<{ run: Run; db: Db }> {
  const snapshot = readFileSync("public/demo-db.tar.gz");
  globalThis.fetch = (async () => new Response(snapshot)) as typeof fetch;
  const db = await demoDb("demo-db.tar.gz");
  // Reach the same database through the client, switching the signed-in user.
  const run: Run = async (as, sql, params = []) => {
    if (as) await db.signIn(db.users!.find((u) => u.id === as)!); else await db.signOut();
    return (db as unknown as { raw: (s: string, p: unknown[]) => Promise<any[]> }).raw(sql, params);
  };
  return { run, db };
}

async function postgresRun(url: string): Promise<{ run: Run; close: () => Promise<void> }> {
  const pool = new pg.Pool({ connectionString: url });
  await pool.query("drop schema if exists public cascade; drop schema if exists auth cascade; create schema public");
  const files = ["supabase/demo/auth-shim.sql", ...readdirSync("supabase/migrations").sort().map((f) => `supabase/migrations/${f}`), "supabase/seed.sql", "supabase/demo/demo-users.sql"];
  for (const f of files) await pool.query(readFileSync(f, "utf8"));
  const run: Run = async (as, sql, params = []) => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query(as ? "set local role authenticated" : "set local role anon");
      await c.query("select set_config('request.jwt.claims', $1, true)", [as ? JSON.stringify({ sub: as }) : ""]);
      const r = await c.query(sql, params);
      await c.query("commit");
      return r.rows;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  };
  return { run, close: () => pool.end() };
}

const backends: [string, () => Promise<{ run: Run; close?: () => Promise<void> }>][] = [["PGlite", pgliteRun]];
if (process.env.TEST_DATABASE_URL) backends.push(["PostgreSQL + PostGIS", () => postgresRun(process.env.TEST_DATABASE_URL!)]);

describe.each(backends)("%s", (_name, make) => {
  let run: Run;
  let close: (() => Promise<void>) | undefined;
  beforeAll(async () => { ({ run, close } = await make()); }, 60_000);
  afterAll(async () => { await close?.(); });

  it("seeds the same 900 made-up places everywhere", async () => {
    const rows = await run(null, "select category::text, count(*)::int n from places group by 1 order by 1");
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(900);
    expect(Object.fromEntries(rows.map((r) => [r.category, r.n]))).toMatchObject({ cafe: 298, pharmacy: 104 });
  });

  it("places in view: a city box, and the whole world without an antipodal error", async () => {
    const city = await run(null, "select * from places_in_view(-3.72, 40.41, -3.69, 40.43)");
    expect(city.length).toBeGreaterThan(0);
    // Geography boxes have great-circle edges, so allow a hair past the corners.
    const e = 0.002;
    expect(city.every((r) => r.lng >= -3.72 - e && r.lng <= -3.69 + e && r.lat >= 40.41 - e && r.lat <= 40.43 + e)).toBe(true);
    const world = await run(null, "select count(*)::int n from places_in_view(-180, -90, 180, 90, max_results => 2000)");
    expect(world[0].n).toBe(900);
  });

  it("nearby: within the radius, nearest first, with walking time", async () => {
    const rows = await run(null, "select * from nearby_places($1, $2, 600)", [SOL.lat, SOL.lng]);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((r) => r.distance_m <= 600)).toBe(true);
    const d = rows.map((r) => r.distance_m);
    expect(d).toEqual([...d].sort((a, b) => a - b));
    expect(rows[0].walk_min).toBe(Math.ceil(rows[0].distance_m / 80));
  });

  it("nearby: filters by category, opening hours in Madrid time and step-free access", async () => {
    const open = await run(null, "select * from nearby_places($1, $2, 1500, array['pharmacy']::place_category[], $3::timestamptz, true)", [SOL.lat, SOL.lng, MON_1530]);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((r) => r.category === "pharmacy" && r.accessible && r.open_now)).toBe(true);
    // Most pharmacies close for lunch; at 15:30 only the 24-hour ones are open.
    const all = await run(null, "select count(*)::int n from nearby_places($1, $2, 1500, array['pharmacy']::place_category[])", [SOL.lat, SOL.lng]);
    expect(open.length).toBeLessThan(all[0].n);
    const night = await run(null, "select count(*)::int n from nearby_places($1, $2, 5000, array['library']::place_category[], '2026-12-14T02:00:00+01:00')", [SOL.lat, SOL.lng]);
    expect(night[0].n).toBe(0);
  });

  it("is_open handles split hours, Sundays and 24 hours", async () => {
    const h = '{"mon":[["09:30","14:00"],["17:00","21:00"]],"sun":[["00:00","24:00"]]}';
    const at = async (ts: string) => (await run(null, "select is_open($1::jsonb, $2::timestamptz) o", [h, ts]))[0].o;
    expect(await at("2026-12-14T10:00:00+01:00")).toBe(true);
    expect(await at("2026-12-14T15:00:00+01:00")).toBe(false);
    expect(await at("2026-12-14T20:59:00+01:00")).toBe(true);
    expect(await at("2026-12-13T03:00:00+01:00")).toBe(true);
    expect(await at("2026-12-15T10:00:00+01:00")).toBe(false);
    // 08:30 UTC on a Monday is 09:30 in Madrid.
    expect(await at("2026-12-14T08:30:00Z")).toBe(true);
  });

  it("is_open follows a night past twelve, into the next day", async () => {
    const h = '{"fri":[["20:00","02:30"]],"sat":[["13:00","16:00"],["20:00","00:00"]]}';
    const at = async (ts: string) => (await run(null, "select is_open($1::jsonb, $2::timestamptz) o", [h, ts]))[0].o;
    expect(await at("2026-12-11T19:59:00+01:00")).toBe(false); // Friday
    expect(await at("2026-12-11T23:30:00+01:00")).toBe(true);
    expect(await at("2026-12-12T02:29:00+01:00")).toBe(true); // already Saturday
    expect(await at("2026-12-12T02:30:00+01:00")).toBe(false);
    expect(await at("2026-12-12T23:59:00+01:00")).toBe(true); // "00:00" is the end of the day
    expect(await at("2026-12-13T00:00:00+01:00")).toBe(false);
  });

  it("the radius search uses the GiST index", async () => {
    const plan = await run(null, "explain (costs off) select * from nearby_places($1, $2, 500)", [SOL.lat, SOL.lng]);
    expect(plan.map((r) => r["QUERY PLAN"]).join("\n")).toMatch(/places_geog_idx/);
  });

  it("density on a hexagon grid and DBSCAN clusters", async () => {
    const cells = await run(null, "select * from place_density(400)");
    expect(cells.reduce((s, c) => s + c.places, 0)).toBe(900);
    expect(cells[0].geojson.type).toBe("Polygon");
    // A 400 m hexagon covers 1.5 * sqrt(3) * 0.4^2 = 0.416 km2 on the ground, so one place in it is 2.4 per km2.
    const one = cells.find((c) => c.places === 1);
    expect(one.per_km2).toBeCloseTo(2.4, 1);
    const [side] = await run(null, "select st_distance(st_pointn(r, 1)::geography, st_pointn(r, 2)::geography) m from (select st_exteriorring(st_geomfromgeojson($1)) r) x", [JSON.stringify(one.geojson)]);
    expect(Math.abs(side.m - 400)).toBeLessThan(2);
    const clusters = await run(null, "select * from place_clusters('cafe', 150)");
    expect(clusters.length).toBeGreaterThan(2);
    expect(clusters[0].places).toBeGreaterThanOrEqual(clusters.at(-1).places);
  });

  it("row-level security: public lists for everyone, private ones for their owner", async () => {
    expect((await run(null, "select name from lists")).map((r) => r.name)).toEqual(["Late-night pharmacies"]);
    expect((await run(ALEX, "select name from lists order by id")).map((r) => r.name)).toEqual(["Quiet cafés to work from", "Late-night pharmacies"]);
    expect((await run(SAM, "select name from lists order by id")).map((r) => r.name)).toEqual(["Late-night pharmacies", "Step-free places for Mum"]);
    expect(await run(SAM, "select * from list_places where list_id = 1")).toEqual([]);
  });

  it("row-level security: only the owner can change a list", async () => {
    await expect(run(SAM, "insert into list_places (list_id, place_id) values (2, 10)")).rejects.toThrow(/row-level security/);
    await expect(run(null, "insert into lists (name) values ('anon')")).rejects.toThrow(/permission denied|row-level security/);
    expect(await run(SAM, "delete from lists where id = 2 returning id")).toEqual([]);
    expect(await run(SAM, "update lists set is_public = true where id = 1 returning id")).toEqual([]);
    const made = await run(SAM, "insert into lists (name, is_public) values ('Sam test', false) returning owner");
    expect(made[0].owner).toBe(SAM);
    // Notes: Sam's own, and not Alex's.
    expect(await run(SAM, "update list_places set note = 'ramp at the back' where list_id = 3 returning note")).not.toEqual([]);
    expect(await run(SAM, "update list_places set note = 'mine now' where list_id = 2 returning note")).toEqual([]);
    await expect(run(SAM, "update list_places set list_id = 2 where list_id = 3")).rejects.toThrow(/row-level security/);
    await expect(run(SAM, `insert into lists (owner, name) values ('${ALEX}', 'Pretending to be Alex')`)).rejects.toThrow(/row-level security/);
  });
});

describe("the demo client", () => {
  it("runs the app's own queries and records them with plans", async () => {
    const { db } = await pgliteRun();
    const logs: string[] = [];
    db.onQuery((q) => logs.push(q.label + (q.plan ? " +plan" : "")));
    const near = await db.nearby({ lat: SOL.lat, lng: SOL.lng, radius_m: 500, categories: ["cafe"], open_at: null, only_accessible: false });
    expect(near.every((r) => r.category === "cafe")).toBe(true);
    await db.signIn(db.users![0]!);
    const lists = await db.lists();
    expect(lists.map((l) => l.name)).toContain("Quiet cafés to work from");
    await expect(db.addToList(3, near[0]!.id)).rejects.toThrow(/row-level security/);
    expect(logs).toContain("Nearby places +plan");
  }, 60_000);
});
