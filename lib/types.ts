export const CATEGORIES = ["cafe", "grocery", "pharmacy", "clinic", "library", "ev_charger", "bike_dock"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  cafe: "Cafés", grocery: "Groceries", pharmacy: "Pharmacies", clinic: "Clinics", library: "Libraries", ev_charger: "EV charging", bike_dock: "Bike docks",
};
export const CATEGORY_COLOR: Record<Category, string> = {
  cafe: "#c2410c", grocery: "#15803d", pharmacy: "#be123c", clinic: "#7c3aed", library: "#1d4ed8", ev_charger: "#0e7490", bike_dock: "#a16207",
};

export interface Nearby {
  id: number; name: string; category: Category; address: string; lat: number; lng: number;
  distance_m: number; walk_min: number; open_now: boolean; accessible: boolean;
}
export interface PlacePoint { id: number; name: string; category: Category; lat: number; lng: number }
export interface DensityCell { geojson: GeoJSON.Polygon; places: number; per_km2: number }
export interface Cluster { cluster: number; places: number; lat: number; lng: number; hull: GeoJSON.Polygon }
export interface List { id: number; owner: string; name: string; is_public: boolean }
export interface ListPlace { place_id: number; name: string; category: Category; note: string | null; lat: number; lng: number; distance_m: number | null }

export interface SearchParams {
  lat: number; lng: number; radius_m: number; categories: Category[] | null; open_at: string | null; only_accessible: boolean;
}

/** What ran, for the query panel: the SQL, how long it took and, where available, the plan. */
export interface QueryLog { label: string; sql: string; params: unknown[]; ms: number; rows: number; plan?: string; error?: string }

export interface User { id: string; email: string }

export interface Db {
  mode: "demo" | "supabase";
  nearby(p: SearchParams): Promise<Nearby[]>;
  allPlaces(categories: Category[] | null): Promise<PlacePoint[]>;
  density(sideM: number, categories: Category[] | null): Promise<DensityCell[]>;
  clusters(category: Category, epsM: number): Promise<Cluster[]>;
  /** Vector tile URL template, when the backend serves tiles; the demo draws GeoJSON instead. */
  tileUrl: string | null;
  user(): User | null;
  users?: User[]; // demo: the people you can be
  signIn(u: User | string): Promise<void>;
  signOut(): Promise<void>;
  lists(): Promise<List[]>;
  listPlaces(listId: number, from?: { lat: number; lng: number }): Promise<ListPlace[]>;
  createList(name: string, isPublic: boolean): Promise<List>;
  addToList(listId: number, placeId: number, note?: string): Promise<void>;
  removeFromList(listId: number, placeId: number): Promise<void>;
  /** Called when who is signed in changes by itself: a session found on load, a link followed, a token that ran out. */
  onUser?(fn: () => void): void;
  onQuery(fn: (q: QueryLog) => void): void;
  /** Demo only, for tests: any SQL as the current user. */
  raw?(sql: string, params: unknown[]): Promise<any[]>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
