// The SQL the app runs, in one place. The demo sends it to PGlite; against Supabase the same
// functions are called as RPCs through PostgREST.
export const Q = {
  nearby: "select * from public.nearby_places(lat => $1, lng => $2, radius_m => $3, categories => $4::place_category[], open_at => $5::timestamptz, only_accessible => $6)",
  allPlaces: "select * from public.places_in_view(-180, -90, 180, 90, categories => $1::place_category[], max_results => 2000)",
  density: "select * from public.place_density(side_m => $1, categories => $2::place_category[])",
  clusters: "select * from public.place_clusters(category => $1::place_category, eps_m => $2)",
  lists: "select id, owner, name, is_public from public.lists order by id",
  listPlaces: "select * from public.list_with_places(list => $1, lat => $2, lng => $3)",
  createList: "insert into public.lists (name, is_public) values ($1, $2) returning id, owner, name, is_public",
  addToList: "insert into public.list_places (list_id, place_id, note) values ($1, $2, $3)",
  removeFromList: "delete from public.list_places where list_id = $1 and place_id = $2",
} as const;
