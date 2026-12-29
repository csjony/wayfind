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
  // Each label goes right of its dot, or left, below or above, whichever covers no dot, no other label and
  // not the starting point.
  type Box = [number, number, number, number];
  const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const taken: Box[] = [[W / 2 - 12, H / 2 - 12, W / 2 + 12, H / 2 + 12], ...results.map((p): Box => [x(p.lng) - 8, y(p.lat) - 8, x(p.lng) + 8, y(p.lat) + 8])];
  const labels = results.map((p) => {
    const px = x(p.lng), py = y(p.lat), w = p.name.length * 8.4;
    const options = [
      { dx: 11, dy: 5, anchor: "start" as const, box: [px + 10, py - 9, px + 12 + w, py + 9] as Box },
      { dx: -11, dy: 5, anchor: "end" as const, box: [px - 12 - w, py - 9, px - 10, py + 9] as Box },
      { dx: 0, dy: 24, anchor: "middle" as const, box: [px - w / 2, py + 9, px + w / 2, py + 28] as Box },
      { dx: 0, dy: -14, anchor: "middle" as const, box: [px - w / 2, py - 30, px + w / 2, py - 9] as Box },
    ];
    const own = (b: Box) => taken.filter((t) => !(t[0] === px - 8 && t[1] === py - 8)).some((t) => hit(b, t));
    const best = options.find((o) => !own(o.box)) ?? options[0]!;
    taken.push(best.box);
    return best;
  });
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
        {results.map((p, i) => {
          const at = labels[i]!;
          return (
            <g key={p.id} transform={`translate(${x(p.lng)} ${y(p.lat)})`} className={hover === p.id ? "pl on" : "pl"}
              onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}>
              <circle r={hover === p.id ? 9 : 7} fill={CATEGORY_COLOR[p.category]} />
              {(hover === p.id || results.length <= 8) && <text x={at.dx} y={at.dy} textAnchor={at.anchor}>{p.name}</text>}
            </g>
          );
        })}
        <g transform={`translate(${W / 2} ${H / 2})`} className="me"><circle r={9} /><circle r={3.5} className="dot" /></g>
      </svg>
      <div className="nomap-note" role="status">
        <b>Street map unavailable</b> <span>{reason} This sketch shows the places found at their true distances; the streets are only for orientation. Click it to move the starting point.</span>
        <button className="retry" onClick={() => location.reload()}>Try again</button>
      </div>
    </div>
  );
}
