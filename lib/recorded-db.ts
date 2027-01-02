// The demo's first screen without the 45 MB download: every place, the default search and the
// public lists come from a recording made in CI from the same database (scripts/record-demo.mjs).
// The first time someone asks for anything else, PostgreSQL with PostGIS starts in the browser
// (lib/demo-db.ts) and every call from then on goes to it, so all results stay real queries.
import type { Db, List, Nearby, PlacePoint, QueryLog, SearchParams, User } from "./types";
import { Q } from "./sql";

export interface Recording {
  search: SearchParams;
  nearby: Nearby[];
  plan: string;
  places: PlacePoint[];
  lists: List[];
}

const sameSearch = (a: SearchParams, b: SearchParams) =>
  a.lat === b.lat && a.lng === b.lng && a.radius_m === b.radius_m && a.only_accessible === b.only_accessible &&
  a.open_at === b.open_at && JSON.stringify(a.categories ?? null) === JSON.stringify(b.categories ?? null);

export function recordedDb(rec: Recording, startLive: () => Promise<Db>, users: User[]): Db {
  let live: Db | null = null;
  let starting: Promise<Db> | null = null;
  const listeners: ((q: QueryLog) => void)[] = [];
  const goLive = () => {
    starting ??= startLive().then((d) => { listeners.forEach((l) => d.onQuery(l)); live = d; return d; });
    starting.catch(() => { starting = null; }); // a dropped connection: the next question tries again
    return starting;
  };
  const log = (label: string, sql: string, params: unknown[], rows: number, plan?: string) =>
    listeners.forEach((l) => l({ label: `${label} (recorded)`, sql, params, ms: 0, rows, plan }));
  const via = <K extends keyof Db>(k: K) =>
    (async (...args: unknown[]) => ((await goLive())[k] as (...a: unknown[]) => unknown)(...args)) as unknown as Db[K];

  return {
    mode: "demo",
    tileUrl: null,
    users,
    get recorded() { return !live; },
    user: () => live?.user() ?? null,
    onQuery: (fn) => { listeners.push(fn); live?.onQuery(fn); },
    nearby: async (p) => {
      if (!live && sameSearch(p, rec.search)) {
        log("Nearby places", Q.nearby, [p.lat, p.lng, p.radius_m, p.categories, p.open_at, p.only_accessible], rec.nearby.length, rec.plan);
        return rec.nearby;
      }
      return (await goLive()).nearby(p);
    },
    allPlaces: async (c) => {
      if (!live && !c) { log("Places for the map", Q.allPlaces, [null], rec.places.length); return rec.places; }
      return (await goLive()).allPlaces(c);
    },
    lists: async () => {
      if (!live) { log("Lists you can see", Q.lists, [], rec.lists.length); return rec.lists; }
      return live.lists();
    },
    density: via("density"),
    clusters: via("clusters"),
    signIn: via("signIn"),
    signOut: async () => { if (live) await live.signOut(); },
    listPlaces: via("listPlaces"),
    createList: via("createList"),
    addToList: via("addToList"),
    removeFromList: via("removeFromList"),
    raw: via("raw"),
  } as Db;
}
