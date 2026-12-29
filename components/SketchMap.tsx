"use client";
// Drawn when the street map can't load (no WebGL, tiles blocked): the walk circle, the starting point and the
// places found, at true distances, over a simple street pattern so the page still reads as a map.
import { CATEGORY_COLOR } from "@/lib/types";
import type { Nearby } from "@/lib/types";
import type { MouseEvent, ReactElement } from "react";

const W = 800, H = 600;

export function SketchMap({ origin, radius, results, hover, reason, onPick, onHover }: {
  origin: { lat: number; lng: number }; radius: number; results: Nearby[]; hover: number | null; reason: string;
  onPick: (p: { lat: number; lng: number }) => void; onHover: (id: number | null) => void;
}) {
  // Metres per pixel so the walk circle fills about two thirds of the shorter side.
  const mpp = (radius * 2) / (Math.min(W, H) * 0.66);
  const kx = 111_320 * Math.cos((origin.lat * Math.PI) / 180), ky = 110_540;
  const x = (lng: number) => W / 2 + ((lng - origin.lng) * kx) / mpp;
  const y = (lat: number) => H / 2 - ((lat - origin.lat) * ky) / mpp;
  const r = radius / mpp;
  // A street pattern for orientation only: a slightly turned grid with a few wider avenues.
  const streets: ReactElement[] = [];
  for (let i = -8; i <= 8; i++) {
    const wide = i % 4 === 0;
    streets.push(<line key={`a${i}`} x1={-200} y1={H / 2 + i * 70} x2={W + 200} y2={H / 2 + i * 70 + 90} className={wide ? "st wide" : "st"} />);
    streets.push(<line key={`b${i}`} x1={W / 2 + i * 82} y1={-200} x2={W / 2 + i * 82 - 70} y2={H + 200} className={i % 3 === 0 ? "st wide" : "st"} />);
  }
  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W, py = ((e.clientY - box.top) / box.height) * H;
    onPick({ lat: +(origin.lat - ((py - H / 2) * mpp) / ky).toFixed(6), lng: +(origin.lng + ((px - W / 2) * mpp) / kx).toFixed(6) });
  };
  return (
    <div className="nomap" role="region" aria-label="Sketch of the places found">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" onClick={pick} aria-hidden="true">
        <rect width={W} height={H} className="ground" />
        <path d={`M${W * 0.68} -20 C ${W * 0.62} ${H * 0.3}, ${W * 0.82} ${H * 0.55}, ${W * 0.74} ${H + 20}`} className="river" />
        <ellipse cx={W * 0.2} cy={H * 0.78} rx={90} ry={55} className="park" />
        {streets}
        <circle cx={W / 2} cy={H / 2} r={r} className="walk" />
        <text x={W / 2} y={H / 2 - r - 8} textAnchor="middle" className="walk-label">{radius} m walk</text>
        {results.map((p) => (
          <g key={p.id} transform={`translate(${x(p.lng)} ${y(p.lat)})`} className={hover === p.id ? "pl on" : "pl"}
            onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}>
            <circle r={hover === p.id ? 9 : 7} fill={CATEGORY_COLOR[p.category]} />
            {(hover === p.id || results.length <= 8) && <text x={11} y={4}>{p.name}</text>}
          </g>
        ))}
        <g transform={`translate(${W / 2} ${H / 2})`} className="me"><circle r={9} /><circle r={3.5} className="dot" /></g>
      </svg>
      <div className="nomap-note" role="status">
        <b>Street map unavailable</b> <span>{reason} This sketch shows the places found at their true distances; the streets are only for orientation. Click it to move the starting point.</span>
        <button className="retry" onClick={() => location.reload()}>Try again</button>
      </div>
    </div>
  );
}
