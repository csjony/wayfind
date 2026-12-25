// Vector tiles for the places layer, made by PostGIS (places_mvt) and cached at Vercel's edge.
// Only built for the Vercel deployment: the static demo build leaves .ts routes out (next.config.ts).

import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const CATS = new Set(["cafe", "grocery", "pharmacy", "clinic", "library", "ev_charger", "bike_dock"]);

export async function GET(req: Request, ctx: { params: Promise<{ z: string; x: string; y: string }> }) {
  const p = await ctx.params;
  const z = Number(p.z), x = Number(p.x), y = Number(p.y.replace(/\.pbf$/, ""));
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 20 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
    return new Response("bad tile", { status: 400 });
  }
  const requested = new URL(req.url).searchParams.get("categories")?.split(",").filter((c) => CATS.has(c)) ?? [];
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("places_mvt", { z, x, y, categories: requested.length ? requested : null });
  if (error) return new Response(error.message, { status: 502 });
  // PostgREST returns bytea as a \x-prefixed hex string.
  const bytes = Buffer.from(String(data ?? "").replace(/^\\x/, ""), "hex");
  return new Response(bytes, {
    headers: {
      "content-type": "application/vnd.mapbox-vector-tile",
      "cache-control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
