import type { NextConfig } from "next";

// Two builds from one codebase:
// - Vercel (default): the app with its tile route, talking to Supabase.
// - WAYFIND_STATIC=1: a static export for GitHub Pages, where the database runs in the
//   browser. Route handlers (.ts) are left out by restricting page extensions to .tsx.
const isStatic = process.env.WAYFIND_STATIC === "1";

const config: NextConfig = {
  reactStrictMode: true,
  // PGlite reaches for Node built-ins behind runtime checks; the browser bundle leaves them out.
  // (Built with webpack: `next build --webpack`, as Turbopack has no equivalent of fallback: false.)
  webpack: (cfg, { isServer, webpack }) => {
    if (isServer) return cfg;
    cfg.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:/, (r: { request: string }) => { r.request = r.request.replace(/^node:/, ""); }));
    cfg.resolve.fallback = { ...cfg.resolve.fallback, fs: false, "fs/promises": false, path: false, url: false, module: false, crypto: false, zlib: false, stream: false, child_process: false, os: false };
    return cfg;
  },
  ...(isStatic
    ? { output: "export", basePath: process.env.WAYFIND_BASE_PATH ?? "", images: { unoptimized: true }, pageExtensions: ["tsx", "jsx"] }
    : { pageExtensions: ["tsx", "ts"] }),
  env: { NEXT_PUBLIC_WAYFIND_STATIC: isStatic ? "1" : "", NEXT_PUBLIC_BASE_PATH: isStatic ? process.env.WAYFIND_BASE_PATH ?? "" : "" },
};
export default config;
