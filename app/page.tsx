"use client";

import dynamic from "next/dynamic";

// The map and the in-browser database only make sense in the browser.
const MapApp = dynamic(() => import("@/components/MapApp"), { ssr: false, loading: () => <div className="boot">Loading Wayfind…</div> });

export default function Page() {
  return <MapApp />;
}
