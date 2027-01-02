// Production: the same SQL functions called through Supabase (PostgREST RPC), with Supabase
// Auth for sign-in. The browser holds only the public anon key; row-level security decides
// what each request may read or change.

import { createClient } from "@supabase/supabase-js";
import type { Category, Db, List, QueryLog } from "./types";

export function supabaseDb(url: string, anonKey: string): Db {
  const sb = createClient(url, anonKey, { auth: { persistSession: true, detectSessionInUrl: true } });
  const listeners: ((q: QueryLog) => void)[] = [];
  let me: { id: string; email: string } | null = null;
  const watchers: (() => void)[] = [];
  sb.auth.onAuthStateChange((_e, s) => {
    const before = me?.id;
    me = s?.user ? { id: s.user.id, email: s.user.email ?? "" } : null;
    if (me?.id !== before) watchers.forEach((w) => w());
  });
  const cats = (c: Category[] | null) => (c && c.length ? c : null);

  async function call<T>(label: string, fn: string, args: Record<string, unknown>): Promise<T[]> {
    const t0 = performance.now();
    const { data, error } = await sb.rpc(fn, args);
    const ms = performance.now() - t0;
    listeners.forEach((l) => l({ label, sql: `rpc ${fn}`, params: [args], ms, rows: Array.isArray(data) ? data.length : 0, error: error?.message }));
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  }
  async function table<T>(label: string, p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
    const t0 = performance.now();
    const { data, error } = await p;
    listeners.forEach((l) => l({ label, sql: "rest", params: [], ms: performance.now() - t0, rows: Array.isArray(data) ? data.length : data ? 1 : 0, error: error?.message }));
    if (error) throw new Error(error.message);
    return data as T;
  }

  return {
    mode: "supabase",
    tileUrl: `${typeof location !== "undefined" ? location.origin : ""}/api/tiles/{z}/{x}/{y}`,
    user: () => me,
    signIn: async (u) => {
      const email = typeof u === "string" ? u : u.email;
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href } });
      if (error) throw new Error(error.message);
    },
    signOut: async () => { await sb.auth.signOut(); },
    onUser: (fn) => { watchers.push(fn); },
    onQuery: (fn) => { listeners.push(fn); },
    nearby: (p) => call("Nearby places", "nearby_places", { lat: p.lat, lng: p.lng, radius_m: p.radius_m, categories: cats(p.categories), open_at: p.open_at, only_accessible: p.only_accessible }),
    allPlaces: (c) => call("Places for the map", "places_in_view", { min_lng: -180, min_lat: -90, max_lng: 180, max_lat: 90, categories: cats(c), max_results: 2000 }),
    density: (side, c) => call("Density on a hexagon grid", "place_density", { side_m: side, categories: cats(c) }),
    clusters: (c, eps) => call("Clusters (DBSCAN)", "place_clusters", { category: c, eps_m: eps }),
    lists: () => table<List[]>("Lists you can see", sb.from("lists").select("id, owner, name, is_public").order("id")),
    listPlaces: (id, from) => call("A list's places", "list_with_places", { list: id, lat: from?.lat ?? null, lng: from?.lng ?? null }),
    createList: (name, isPublic) => table<List>("Create a list", sb.from("lists").insert({ name, is_public: isPublic }).select("id, owner, name, is_public").single()),
    addToList: async (l, p, note) => { await table("Add to a list", sb.from("list_places").insert({ list_id: l, place_id: p, note: note ?? null })); },
    removeFromList: async (l, p) => { await table("Remove from a list", sb.from("list_places").delete().eq("list_id", l).eq("place_id", p)); },
  };
}
