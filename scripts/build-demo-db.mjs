// Builds the demo's database snapshot: the same migrations and seed as production, plus the
// Supabase auth shim and two made-up users, run in PGlite and saved as a data directory the
// browser loads in a couple of seconds. Usage: node scripts/build-demo-db.mjs public/demo-db.tar.gz
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const out = process.argv[2] ?? "public/demo-db.tar.gz";
const db = await PGlite.create({ extensions: { postgis } });
const files = ["supabase/demo/auth-shim.sql", ...readdirSync("supabase/migrations").sort().map((f) => `supabase/migrations/${f}`), "supabase/seed.sql", "supabase/demo/demo-users.sql"];
for (const f of files) await db.exec(readFileSync(f, "utf8"));
await db.exec("vacuum analyze");
const { rows } = await db.query("select (select count(*) from places) places, (select count(*) from lists) lists");
const dump = await db.dumpDataDir("gzip");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(await dump.arrayBuffer()));
console.log(`${rows[0].places} places, ${rows[0].lists} lists -> ${out} (${(dump.size / 1e6).toFixed(1)} MB)`);
process.exit(0);
