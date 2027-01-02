// Records what the map shows on its first screen (every place, the default search and the
// public lists) from the demo database, so the page can draw at once and start PostgreSQL in
// the browser only when someone changes the search. Usage: node scripts/record-demo.mjs
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { readFileSync, writeFileSync } from "node:fs";

const snapshot = new Blob([readFileSync("public/demo-db.tar.gz")]);
const pg = await PGlite.create({ loadDataDir: snapshot, extensions: { postgis } });
await pg.exec("set search_path to public, extensions");
// The queries, read from lib/sql.ts so the recording runs exactly what the app runs.
const sql = Object.fromEntries([...readFileSync("lib/sql.ts", "utf8").matchAll(/^\s+(\w+): "(.*)",$/gm)].map((m) => [m[1], m[2]]));
// The map's first search (components/MapApp.tsx): pharmacies within 600 m of Sol, open on Monday at 15:30.
// The page compares these with its own starting values and goes straight to the live database if they differ.
const DEFAULT = { lat: 40.4168, lng: -3.7038, radius_m: 600, categories: ["pharmacy"], open_at: "2026-12-14T15:30:00+01:00", only_accessible: false };

async function asAnon(text, params) {
  return pg.transaction(async (tx) => {
    await tx.exec("set local role anon");
    await tx.query("select set_config('request.jwt.claims', '', true)");
    return (await tx.query(text, params)).rows;
  });
}
const p = DEFAULT;
const nearbyParams = [p.lat, p.lng, p.radius_m, p.categories, p.open_at, p.only_accessible];
const nearby = await asAnon(sql.nearby, nearbyParams);
const plan = (await asAnon(`explain (analyze, costs off, summary off, timing off) ${sql.nearby}`, nearbyParams)).map((r) => r["QUERY PLAN"]).join("\n");
const recorded = { search: p, nearby, plan, places: await asAnon(sql.allPlaces, [null]), lists: await asAnon(sql.lists, []) };
writeFileSync("public/demo-recorded.json", JSON.stringify(recorded));
console.log(`Recorded ${recorded.places.length} places, ${nearby.length} search results -> public/demo-recorded.json`);
process.exit(0);
