// Vector tiles for the places layer, made by PostGIS (places_mvt) and cached at Vercel's edge.
// Only built for the Vercel deployment: the static demo build leaves .ts routes out (next.config.ts).

import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const CATS = new Set(["cafe", "grocery", "pharmacy", "clinic", "library", "ev_charger", "bike_dock"]);

export async function GET(req: Request, ctx: { params: Promise<{ z: string; x: string; y: string }> }) {
  const p = await ctx.params;
  const parts = [p.z, p.x, p.y.replace(/\.pbf$/, "")];
  const [z, x, y] = parts.map(Number) as [number, number, number];
  if (!parts.every((n) => /^\d{1,7}$/.test(n)) || z > 20 || x >= 2 ** z || y >= 2 ** z) {
    return new Response("bad tile", { status: 400 });
  }
  const requested = new URL(req.url).searchParams.get("categories")?.split(",").filter((c) => CATS.has(c)) ?? [];
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("places_mvt", { z, x, y, categories: requested.length ? requested : null });
  if (error) {
    console.error("places_mvt", { z, x, y }, error.message);
    return new Response("the tile couldn't be made", { status: 502, headers: { "cache-control": "no-store" } });
  }
  // PostgREST returns bytea as a \x-prefixed hex string.
  const bytes = Buffer.from(String(data ?? "").replace(/^\\x/, ""), "hex");
  return new Response(bytes, {
    headers: {
      "content-type": "application/vnd.mapbox-vector-tile",
      "cache-control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
