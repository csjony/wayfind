"use client";

import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { demoDb, USERS } from "@/lib/demo-db";
import { recordedDb, type Recording } from "@/lib/recorded-db";
import { supabaseDb } from "@/lib/supabase-db";
import { SketchMap } from "./SketchMap";
import { CATEGORIES, CATEGORY_COLOR, CATEGORY_LABEL, type Category, type Cluster, type Db, type DensityCell, type List, type ListPlace, type Nearby, type QueryLog } from "@/lib/types";

const STYLE = "https://tiles.openfreemap.org/styles/positron";
const SOL = { lat: 40.4168, lng: -3.7038 };
// Fixed moments, so "open at" means the same thing whenever you look. December in Madrid is UTC+1.
const WHEN: { id: string; label: string; at: () => string | null }[] = [
  { id: "any", label: "Any time", at: () => null },
  { id: "now", label: "Right now", at: () => new Date().toISOString() },
  { id: "mon9", label: "Monday 9:00", at: () => "2026-12-14T09:00:00+01:00" },
  { id: "mon15", label: "Monday 15:30", at: () => "2026-12-14T15:30:00+01:00" },
  { id: "sun13", label: "Sunday 13:00", at: () => "2026-12-13T13:00:00+01:00" },
  { id: "night", label: "2:00 at night", at: () => "2026-12-14T02:00:00+01:00" },
];
// "Monday 15:30" keeps its capital; "Right now" reads "right now" in a sentence.
const openLabel = (l: string) => (/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(l) ? l : l.charAt(0).toLowerCase() + l.slice(1));
const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const circle = (lat: number, lng: number, r: number): GeoJSON.Feature => ({
  type: "Feature", properties: {},
  geometry: { type: "Polygon", coordinates: [Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * 2 * Math.PI;
    return [lng + (r / (111_320 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (r / 110_540) * Math.sin(a)];
  })] },
});
const points = <T extends { lat: number; lng: number }>(rows: T[], props: (r: T) => Record<string, unknown>): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection", features: rows.map((r) => ({ type: "Feature", properties: props(r), geometry: { type: "Point", coordinates: [r.lng, r.lat] } })),
});
const metres = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

export default function MapApp() {
  const [db, setDb] = useState<Db | null>(null);
  const [boot, setBoot] = useState("Starting");
  // The in-browser database: not started yet (the first screen is recorded), starting, running, or failed.
  const [live, setLive] = useState<"off" | "starting" | "on" | "failed">("off");
  const [noMap, setNoMap] = useState<string | null>(null);
  const [origin, setOrigin] = useState(SOL);
  const [radius, setRadius] = useState(600);
  const [cats, setCats] = useState<Category[]>(["pharmacy"]);
  const [when, setWhen] = useState("mon15");
  const [stepFree, setStepFree] = useState(false);
  const [results, setResults] = useState<Nearby[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [layer, setLayer] = useState<"places" | "density" | "clusters">("places");
  const [clusterCat, setClusterCat] = useState<Category>("cafe");
  const [tab, setTab] = useState<"search" | "lists" | "queries">("search");
  const [lists, setLists] = useState<List[]>([]);
  const [openList, setOpenList] = useState<number | null>(null);
  const [listPlaces, setListPlaces] = useState<ListPlace[]>([]);
  const [queries, setQueries] = useState<QueryLog[]>([]);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [, force] = useState(0);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const ready = useRef(false);

  // Pick the backend: Supabase when configured; otherwise the demo, which draws its first screen from a
  // recording and starts PostgreSQL in the browser only when someone asks for something else.
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const startLive = () => {
      setLive("starting");
      return demoDb(`${base}/demo-db.tar.gz`, setBoot).then(
        (d) => { setLive("on"); force((n) => n + 1); return d; },
        (e) => { setLive("failed"); setBoot(`Couldn't start the database in this browser: ${(e as Error).message ?? e}`); throw e; },
      );
    };
    const make: Promise<Db> = url && key
      ? Promise.resolve(supabaseDb(url, key))
      : fetch(`${base}/demo-recorded.json`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((rec: Recording) => recordedDb(rec, startLive, USERS), () => startLive());
    make.then((d) => { d.onUser?.(() => force((n) => n + 1)); d.onQuery((q) => setQueries((qs) => [q, ...qs].slice(0, 12))); setDb(d); }).catch((e) => setBoot(`Couldn't start the database: ${e}`));
  }, []);

  const say = useCallback((text: string, bad = false) => { setMessage({ text, bad }); setTimeout(() => setMessage(null), 5000); }, []);

  // The map.
  useEffect(() => {
    if (!mapEl.current || map.current) return;
    // Without WebGL the map can't be drawn; the search and the list still work.
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    if (!gl) { setNoMap("This browser can't draw maps (WebGL is off or missing)."); return; }
    // Bundlers move MapLibre's code, so point it at the worker file copied into public/ at build time.
    maplibregl.setWorkerUrl(new URL(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/maplibre-gl-worker.mjs`, window.location.origin).href);
    const m = new maplibregl.Map({ container: mapEl.current, style: STYLE, center: [SOL.lng, SOL.lat], zoom: 14.2, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    // If the street map can't be fetched, say so on the map instead of leaving it grey.
    m.on("error", (e) => { if (!m.isStyleLoaded()) setNoMap("The street map didn't load just now."); });
    m.getCanvas().addEventListener("webglcontextlost", () => setNoMap("The browser stopped drawing the map to save memory."));
    map.current = m;
    m.on("load", () => {
      setNoMap(null); // it was only slow
      const src = (id: string) => m.addSource(id, { type: "geojson", data: empty });
      ["radius", "origin", "results", "density", "clusters", "list"].forEach(src);
      m.addLayer({ id: "density", type: "fill", source: "density", paint: { "fill-color": ["interpolate", ["linear"], ["get", "per_km2"], 0, "#fff7ec", 35, "#fdbb84", 100, "#e34a33", 200, "#7f0000"], "fill-opacity": 0.55, "fill-outline-color": "#fff" }, layout: { visibility: "none" } });
      m.addLayer({ id: "clusters", type: "fill", source: "clusters", paint: { "fill-color": "#1d4ed8", "fill-opacity": 0.18 }, layout: { visibility: "none" } });
      m.addLayer({ id: "clusters-line", type: "line", source: "clusters", paint: { "line-color": "#1d4ed8", "line-width": 2 }, layout: { visibility: "none" } });
      m.addLayer({ id: "radius", type: "fill", source: "radius", paint: { "fill-color": "#0f766e", "fill-opacity": 0.07 } });
      m.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": "#0f766e", "line-width": 1.5, "line-dasharray": [2, 2] } });
      ready.current = true;
      force((n) => n + 1);
    });
    m.on("click", (e: MapMouseEvent) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: ["places", "results"].filter((l) => m.getLayer(l)) });
      if (hit.length) {
        const f = hit[0]!;
        // As text, not HTML: names come from the database.
        const label = document.createElement("div"), name = document.createElement("b");
        name.textContent = f.properties.name;
        label.append(name, document.createElement("br"), CATEGORY_LABEL[f.properties.category as Category]);
        new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setDOMContent(label).addTo(m);
        return;
      }
      setOrigin({ lat: +e.lngLat.lat.toFixed(6), lng: +e.lngLat.lng.toFixed(6) });
    });
    return () => { m.remove(); map.current = null; };
  }, []);

  // The places layer: tiles from PostGIS when the backend serves them, GeoJSON in the demo.
  useEffect(() => {
    const m = map.current;
    if (!db || !m || !ready.current || m.getSource("places")) return;
    const color: maplibregl.ExpressionSpecification = ["match", ["get", "category"], ...CATEGORIES.flatMap((c) => [c, CATEGORY_COLOR[c]]), "#555"] as unknown as maplibregl.ExpressionSpecification;
    const add = (layerSrc: Partial<maplibregl.CircleLayerSpecification>) => {
      m.addLayer({ id: "places", type: "circle", source: "places", ...layerSrc,
        paint: { "circle-color": color, "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2, 15, 4.5, 18, 8], "circle-stroke-color": "#fff", "circle-stroke-width": 1, "circle-opacity": 0.75 } } as maplibregl.CircleLayerSpecification, "radius");
      m.addLayer({ id: "list", type: "circle", source: "list", paint: { "circle-radius": 9, "circle-color": "#facc15", "circle-stroke-color": "#713f12", "circle-stroke-width": 2 } });
      m.addLayer({ id: "results", type: "circle", source: "results", paint: { "circle-radius": ["case", ["==", ["get", "id"], -1], 10, 7], "circle-color": color, "circle-stroke-color": "#111", "circle-stroke-width": 2 } });
      m.addLayer({ id: "origin", type: "circle", source: "origin", paint: { "circle-radius": 8, "circle-color": "#0f766e", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
      m.on("mouseenter", "results", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "results", () => (m.getCanvas().style.cursor = ""));
    };
    if (db.tileUrl) {
      m.addSource("places", { type: "vector", tiles: [db.tileUrl], minzoom: 10, maxzoom: 16 });
      add({ "source-layer": "places" });
    } else {
      m.addSource("places", { type: "geojson", data: empty });
      add({});
      db.allPlaces(null).then((rows) => (m.getSource("places") as GeoJSONSource).setData(points(rows, (r) => ({ id: r.id, name: r.name, category: r.category })))).catch((e) => say(e.message, true));
    }
  }, [db, ready.current]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search whenever the inputs change.
  const asked = useRef(0);
  const search = useCallback(async () => {
    if (!db) return;
    const turn = ++asked.current; // answers can arrive out of order; only the last question counts
    try {
      const rows = await db.nearby({ lat: origin.lat, lng: origin.lng, radius_m: radius, categories: cats.length ? cats : null, open_at: WHEN.find((w) => w.id === when)!.at(), only_accessible: stepFree });
      if (turn === asked.current) setResults(rows);
    } catch (e) { if (turn === asked.current) say((e as Error).message, true); }
  }, [db, origin, radius, cats, when, stepFree, say]);
  useEffect(() => {
    // A dragged slider asks once it rests, not at every step.
    const t = setTimeout(search, asked.current ? 120 : 0);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource("radius") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [circle(origin.lat, origin.lng, radius)] });
    (m.getSource("origin") as GeoJSONSource | undefined)?.setData(points([origin], () => ({})));
    (m.getSource("results") as GeoJSONSource | undefined)?.setData(points(results, (r) => ({ id: r.id === hover ? -1 : r.id, name: r.name, category: r.category })));
  }, [origin, radius, results, hover, ready.current]); // eslint-disable-line react-hooks/exhaustive-deps

  // Density and cluster layers.
  useEffect(() => {
    const m = map.current;
    if (!db || !m || !ready.current) return;
    const vis = (id: string, on: boolean) => m.getLayer(id) && m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("density", layer === "density");
    vis("clusters", layer === "clusters");
    vis("clusters-line", layer === "clusters");
    if (m.getLayer("places")) m.setPaintProperty("places", "circle-opacity", layer === "places" ? 0.75 : 0.25);
    let current = true;
    const failed = (e: Error) => { if (current) say(e.message, true); };
    if (layer === "density") {
      db.density(250, cats.length ? cats : null).then((cells: DensityCell[]) => void (current && (m.getSource("density") as GeoJSONSource).setData({
        type: "FeatureCollection", features: cells.map((c) => ({ type: "Feature", properties: { per_km2: c.per_km2, places: c.places }, geometry: c.geojson })),
      }))).catch(failed);
    }
    if (layer === "clusters") {
      db.clusters(clusterCat, 150).then((cs: Cluster[]) => void (current && (m.getSource("clusters") as GeoJSONSource).setData({
        type: "FeatureCollection", features: cs.map((c) => ({ type: "Feature", properties: { places: c.places }, geometry: c.hull })),
      }))).catch(failed);
    }
    return () => { current = false; };
  }, [db, layer, cats, clusterCat, say, ready.current]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lists, as row-level security lets the current user see them.
  const refreshLists = useCallback(async () => {
    try { if (db) setLists(await db.lists()); } catch (e) { say((e as Error).message, true); }
  }, [db, say]);
  const meId = db?.user()?.id;
  useEffect(() => { refreshLists(); }, [refreshLists, meId]);
  useEffect(() => {
    if (!db || openList === null) { setListPlaces([]); return; }
    db.listPlaces(openList, origin).then(setListPlaces).catch((e) => say(e.message, true));
  }, [db, openList, origin, say]);
  useEffect(() => {
    (map.current?.getSource("list") as GeoJSONSource | undefined)?.setData(points(listPlaces, (p) => ({ name: p.name, category: p.category })));
  }, [listPlaces]);

  const me = db?.user() ?? null;
  const mine = lists.filter((l) => me && l.owner === me.id);
  const owner = (id: string) => db?.users?.find((u) => u.id === id)?.email.split("@")[0] ?? (me?.id === id ? "you" : "someone");

  const save = async (placeId: number, listId: number) => {
    try { await db!.addToList(listId, placeId); say("Saved to the list"); if (openList === listId) setListPlaces(await db!.listPlaces(listId, origin)); }
    catch (e) { say(`The database refused: ${(e as Error).message}`, true); }
  };

  const unsave = async (placeId: number, listId: number) => {
    try { await db!.removeFromList(listId, placeId); setListPlaces(await db!.listPlaces(listId, origin)); }
    catch (e) { say((e as Error).message, true); }
  };
  const beSomeone = async (change: () => Promise<void>) => {
    try { await change(); setOpenList(null); force((n) => n + 1); refreshLists(); } catch (e) { say((e as Error).message, true); }
  };

  const toggleCat = (c: Category) => setCats((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));
  const openCount = results.filter((r) => r.open_now).length;
  const fly = (lat: number, lng: number) => map.current?.flyTo({ center: [lng, lat], zoom: Math.max(map.current.getZoom(), 15.5) });

  const resultList = useMemo(() => results.map((r) => (
    <li key={r.id} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)} className={hover === r.id ? "on" : ""}>
      <button className="row" onClick={() => fly(r.lat, r.lng)}>
        <span className="dot" style={{ background: CATEGORY_COLOR[r.category] }} />
        <span className="name"><b>{r.name}</b><small>{r.address}</small></span>
        <span className="dist"><b>{metres(r.distance_m)}</b><small>{r.walk_min} min walk</small></span>
      </button>
      <div className="tags">
        {when !== "any" && <span className={r.open_now ? "open" : "closed"}>{r.open_now ? "Open" : "Closed"}</span>}
        {r.accessible && <span>Step-free</span>}
        {mine.length > 0 && (
          <select aria-label={`Save ${r.name}`} value="" onChange={(e) => e.target.value && save(r.id, Number(e.target.value))}>
            <option value="">Save to…</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}{l.owner !== me?.id ? ` (${owner(l.owner)}'s)` : ""}</option>)}
          </select>
        )}
      </div>
    </li>
  )), [results, hover, when, lists, me, mine.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="app">
      <div className="panel">
        <header>
          <h1>Wayfind</h1>
          <p>Find places that are open and a short walk away, like a pharmacy open on a Monday afternoon. Click the map to move the starting point.</p>
          {db?.mode === "demo" && (
            <p className="demo">
              Made-up places in central Madrid.{" "}
              {live === "on" ? "PostgreSQL with PostGIS is running in your browser; every result below is a real query."
                : live === "starting" ? <span role="status"><span className="spin" aria-hidden="true" /> {boot}…</span>
                : live === "failed" ? <span className="bad">{boot}</span>
                : "This first view was recorded from the database; change the search and the real database starts in your browser."}
            </p>
          )}
        </header>
        <nav className="tabs" role="tablist">
          {(["search", "lists", "queries"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "search" ? "Search" : t === "lists" ? "Lists" : `Queries${queries.length ? ` (${queries.length})` : ""}`}
            </button>
          ))}
        </nav>

        {tab === "search" && (
          <section>
            <div className="chips">
              {CATEGORIES.map((c) => (
                <button key={c} className={cats.includes(c) ? "chip on" : "chip"} onClick={() => toggleCat(c)} aria-pressed={cats.includes(c)}>
                  <span className="dot" style={{ background: CATEGORY_COLOR[c] }} />{CATEGORY_LABEL[c]}
                </button>
              ))}
            </div>
            <label className="field">Within <b>{metres(radius)}</b>, about {Math.ceil(radius / 80)} minutes on foot
              <input type="range" min={200} max={2000} step={50} value={radius} onChange={(e) => setRadius(+e.target.value)} aria-label="Radius" />
            </label>
            <div className="row2">
              <label className="field">Open at
                <select value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Open at">{WHEN.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>
              </label>
              <label className="check"><input type="checkbox" checked={stepFree} onChange={(e) => setStepFree(e.target.checked)} /> Step-free only</label>
            </div>
            <div className="layers" role="radiogroup" aria-label="Map view">
              {(["places", "density", "clusters"] as const).map((l) => (
                <button key={l} role="radio" aria-checked={layer === l} className={layer === l ? "on" : ""} onClick={() => setLayer(l)}>
                  {l === "places" ? "Places" : l === "density" ? "Density" : "Clusters"}
                </button>
              ))}
              {layer === "clusters" && (
                <select value={clusterCat} onChange={(e) => setClusterCat(e.target.value as Category)} aria-label="Cluster category">
                  {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                </select>
              )}
            </div>
            <p className="summary">
              {db ? <><b>{results.length}</b> {results.length === 1 ? "place" : "places"}{when !== "any" && <>, all open {openLabel(WHEN.find((w) => w.id === when)!.label)}</>}{stepFree && ", step-free"}. Nearest first.</> : boot}
              {when === "any" && results.length > 0 && <> {openCount} open now.</>}
            </p>
            <ol className="results">{resultList}</ol>
          </section>
        )}

        {tab === "lists" && db && (
          <section>
            <div className="who">
              {me ? <p>Signed in as <b>{me.email}</b>. <button className="link" onClick={() => beSomeone(() => db.signOut())}>Sign out</button></p>
                : <p>Not signed in: you see public lists only.</p>}
              {db.users && (
                <div className="as">Be:{db.users.map((u) => (
                  <button key={u.id} className={me?.id === u.id ? "chip on" : "chip"} onClick={() => beSomeone(() => db.signIn(u))}>{u.email.split("@")[0]}</button>
                ))}</div>
              )}
              {!db.users && !me && <SignIn db={db} say={say} />}
            </div>
            <p className="muted">Row-level security in PostgreSQL decides which lists each person sees: public lists, plus their own. Try saving a place to someone else's public list.</p>
            <ul className="lists">
              {lists.map((l) => (
                <li key={l.id} className={openList === l.id ? "on" : ""}>
                  <button className="row" onClick={() => setOpenList(openList === l.id ? null : l.id)}>
                    <span className="name"><b>{l.name}</b><small>{l.owner === me?.id ? "Yours" : `${owner(l.owner)}'s`} · {l.is_public ? "public" : "private"}</small></span>
                  </button>
                  {openList === l.id && (
                    <ol className="results">
                      {listPlaces.map((p) => (
                        <li key={p.place_id}><button className="row" onClick={() => fly(p.lat, p.lng)}>
                          <span className="dot" style={{ background: CATEGORY_COLOR[p.category] }} />
                          <span className="name"><b>{p.name}</b><small>{CATEGORY_LABEL[p.category]}</small></span>
                          {p.distance_m !== null && <span className="dist"><b>{metres(p.distance_m)}</b></span>}
                        </button>{l.owner === me?.id && <button className="link" aria-label={`Remove ${p.name}`} onClick={() => unsave(p.place_id, l.id)}>Remove</button>}</li>
                      ))}
                      {!listPlaces.length && <li className="muted">Nothing saved yet.</li>}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
            {me && <NewList db={db} onMade={() => refreshLists()} say={say} />}
          </section>
        )}

        {tab === "queries" && (
          <section className="queries">
            <p className="muted">The last queries, newest first, with their plans: the radius search uses the GiST index on <code>places.geog</code>.</p>
            {queries.map((q, i) => (
              <details key={i} open={i === 0}>
                <summary><b>{q.label}</b> <span>{q.rows} rows · {q.ms.toFixed(1)} ms</span>{q.error && <em> refused</em>}</summary>
                <pre>{q.sql}</pre>
                <pre className="params">{JSON.stringify(q.params)}</pre>
                {q.error && <pre className="err">{q.error}</pre>}
                {q.plan && <pre className="plan">{q.plan}</pre>}
              </details>
            ))}
          </section>
        )}
        <footer>Places are made up. Map © OpenStreetMap contributors, OpenFreeMap.</footer>
      </div>
      <div className="map" ref={mapEl} />
      {noMap && <SketchMap origin={origin} radius={radius} results={results} hover={hover} reason={noMap} onPick={setOrigin} onHover={setHover} />}
      {!db && <div className="boot">{boot}…</div>}
      {message && <div className={message.bad ? "toast bad" : "toast"} role="status">{message.text}</div>}
    </main>
  );
}

function NewList({ db, onMade, say }: { db: Db; onMade: () => void; say: (t: string, bad?: boolean) => void }) {
  const [name, setName] = useState("");
  const [pub, setPub] = useState(false);
  return (
    <form className="newlist" onSubmit={async (e) => {
      e.preventDefault();
      try { await db.createList(name.trim(), pub); setName(""); onMade(); say("List created"); } catch (err) { say((err as Error).message, true); }
    }}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New list name" maxLength={80} aria-label="New list name" />
      <label className="check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> Public</label>
      <button disabled={!name.trim()}>Create</button>
    </form>
  );
}

function SignIn({ db, say }: { db: Db; say: (t: string, bad?: boolean) => void }) {
  const [email, setEmail] = useState("");
  return (
    <form className="newlist" onSubmit={async (e) => { e.preventDefault(); try { await db.signIn(email); say("Check your email for a sign-in link"); } catch (err) { say((err as Error).message, true); } }}>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" required />
      <button>Email me a link</button>
    </form>
  );
}
