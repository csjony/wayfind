// The demo's database: PostgreSQL 17 with PostGIS, compiled to WebAssembly (PGlite), running
// in the browser. It starts from a snapshot built in CI from the same migrations and seed as
// production, and each query runs as the anon or authenticated role with the JWT claims set
// the way Supabase sets them, so row-level security behaves exactly as it does there.

import { PGlite, type Transaction } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { Q } from "./sql";
import type { Category, Db, List, QueryLog, User } from "./types";

export const USERS: User[] = [
  { id: "11111111-1111-4111-8111-111111111111", email: "alex@example.com" },
  { id: "22222222-2222-4222-8222-222222222222", email: "sam@example.com" },
];

export async function demoDb(snapshotUrl: string, onProgress?: (msg: string) => void): Promise<Db> {
  onProgress?.("Downloading PostgreSQL, PostGIS and the data (about 45 MB the first time)");
  const snapshot = await (await fetch(snapshotUrl)).blob();
  onProgress?.("Starting PostgreSQL with PostGIS in your browser");
  const pg = await PGlite.create({ loadDataDir: snapshot, extensions: { postgis } });
  await pg.exec("set search_path to public, extensions"); // Supabase's; PGlite starts with its own
  let me: User | null = null;
  const listeners: ((q: QueryLog) => void)[] = [];

  async function run<T>(label: string, sql: string, params: unknown[], opts: { explain?: boolean } = {}): Promise<T[]> {
    const t0 = performance.now();
    try {
      const out = await pg.transaction(async (tx: Transaction) => {
        await tx.exec(me ? "set local role authenticated" : "set local role anon");
        await tx.query("select set_config('request.jwt.claims', $1, true)", [me ? JSON.stringify({ sub: me.id, role: "authenticated" }) : ""]);
        const res = await tx.query<T>(sql, params);
        const ms = performance.now() - t0;
        let plan: string | undefined;
        if (opts.explain) {
          const p = await tx.query<{ "QUERY PLAN": string }>(`explain (analyze, costs off, summary off, timing off) ${sql}`, params);
          plan = p.rows.map((r) => r["QUERY PLAN"]).join("\n");
        }
        return { rows: res.rows, ms, plan };
      });
      listeners.forEach((l) => l({ label, sql, params, ms: out.ms, rows: out.rows.length, plan: out.plan }));
      return out.rows;
    } catch (e) {
      listeners.forEach((l) => l({ label, sql, params, ms: performance.now() - t0, rows: 0, error: (e as Error).message }));
      throw e;
    }
  }
  const cats = (c: Category[] | null) => (c && c.length ? c : null);

  return {
    // For tests: run any SQL as the current user.
    raw: (sql: string, params: unknown[]) => run("SQL", sql, params),
    mode: "demo",
    tileUrl: null,
    users: USERS,
    user: () => me,
    signIn: async (u) => { me = typeof u === "string" ? USERS.find((x) => x.email === u) ?? null : u; },
    signOut: async () => { me = null; },
    onQuery: (fn) => { listeners.push(fn); },
    nearby: (p) => run("Nearby places", Q.nearby, [p.lat, p.lng, p.radius_m, cats(p.categories), p.open_at, p.only_accessible], { explain: true }),
    allPlaces: (c) => run("Places for the map", Q.allPlaces, [cats(c)]),
    density: (side, c) => run("Density on a hexagon grid", Q.density, [side, cats(c)]),
    clusters: (c, eps) => run("Clusters (DBSCAN)", Q.clusters, [c, eps]),
    lists: () => run<List>("Lists you can see", Q.lists, []),
    listPlaces: (id, from) => run("A list's places", Q.listPlaces, [id, from?.lat ?? null, from?.lng ?? null]),
    createList: async (name, isPublic) => (await run<List>("Create a list", Q.createList, [name, isPublic]))[0]!,
    addToList: async (l, p, note) => { await run("Add to a list", Q.addToList, [l, p, note ?? null]); },
    removeFromList: async (l, p) => { await run("Remove from a list", Q.removeFromList, [l, p]); },
  };
}
