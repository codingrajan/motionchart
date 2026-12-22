// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Post-build checks for the shipped bundle (roles 6 + 7: MC-D-004 fonts, MC-D-012 muxers, MC-D-015 UI face). Checks only.
//   node scripts/check-dist.mjs [distDir]   (runs as the tail of `pnpm build`; the fixtures in check-dist.test.ts pass a dir)
// 1. every woff2 in dist is byte-identical to a pinned @fontsource file, and the two sets are exact and within budget:
//    canvas (gated) = fonts.sha256.json, ≤ 160 KB; UI (MC UI Sans, lazy) = ui-fonts.sha256.json, ≤ 50,000 B;
// 2. every @font-face in the built CSS is "MC UI Sans", font-display swap, unicode-range, same-origin url — no CSS face
//    may carry a canvas family name (the canvas faces load only through the boot gate);
// 3. no external font host in src/, index.html or the built CSS/JS, and no absolute url() in the built CSS;
// 4. the OFL and MIT texts ship; 5. the muxers' shipped code has no network API.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const app = resolve(import.meta.dirname, "..");
const dist = resolve(process.argv[2] ?? join(app, "dist"));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const pins = (rel) => JSON.parse(readFileSync(join(app, rel), "utf8"));
const SETS = [
  { name: "canvas", pins: pins("src/engine/fonts.sha256.json"), budget: 160 * 1024 },
  { name: "ui", pins: pins("src/ui/ui-fonts.sha256.json"), budget: 50_000 },
];
const CANVAS_FAMILIES = ["Instrument Sans", "Archivo", "Archivo Narrow", "IBM Plex Mono"];
const fail = [];
const walk = (d) =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );
const built = walk(dist);

// 1. font sets
const woff2 = built.filter((p) => p.endsWith(".woff2"));
const found = Object.fromEntries(SETS.map((s) => [s.name, []]));
for (const p of woff2) {
  const h = sha(p);
  const set = SETS.find((s) => Object.values(s.pins).includes(h));
  if (set) found[set.name].push(p);
  else fail.push(`woff2 not byte-identical to a pinned font: ${p}`);
}
for (const s of SETS) {
  const files = found[s.name];
  const total = files.reduce((n, p) => n + statSync(p).size, 0);
  console.log(`check-dist: ${s.name} set ${files.length} woff2, ${total} B (budget ${s.budget} B)`);
  for (const p of files) console.log(`  ${p.slice(dist.length + 1)} ${statSync(p).size} B`);
  const want = new Set(Object.values(s.pins));
  const got = new Set(files.map(sha));
  if (files.length !== want.size || [...want].some((h) => !got.has(h)))
    fail.push(`${s.name} set is ${files.length} files, pinned ${want.size} — not the exact set`);
  if (total > s.budget) fail.push(`${s.name} woff2 total ${total} B > ${s.budget} B budget`);
}

// 2 + 3. built CSS
for (const p of built.filter((f) => f.endsWith(".css"))) {
  const css = readFileSync(p, "utf8");
  for (const [, body] of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const family = /font-family:\s*["']?([^;"']+)/.exec(body)?.[1]?.trim();
    if (family !== "MC UI Sans") {
      fail.push(
        CANVAS_FAMILIES.includes(family)
          ? `CSS @font-face declares canvas family "${family}" outside the boot gate (${p})`
          : `CSS @font-face family "${family}" is not MC UI Sans (${p})`,
      );
    }
    if (!/font-display:\s*swap/.test(body))
      fail.push(`UI @font-face without font-display: swap (${p})`);
    if (!/unicode-range:/.test(body)) fail.push(`UI @font-face without unicode-range (${p})`);
  }
  for (const [, u] of css.matchAll(/url\(\s*["']?([^"')]+)/g)) {
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u) && !u.startsWith("data:"))
      fail.push(`absolute url() in built CSS: ${u} (${p})`);
  }
}
const hostScan = [
  ...walk(join(app, "src")),
  join(app, "index.html"),
  ...built.filter((f) => /\.(css|js)$/.test(f)),
];
for (const p of hostScan) {
  if (/googleapis|gstatic|use\.typekit|fonts\.bunny/.test(readFileSync(p, "utf8")))
    fail.push(`external font host referenced in ${p}`);
}

// 4. licence texts
for (const f of [
  "fonts/Archivo-OFL.txt",
  "fonts/ArchivoNarrow-OFL.txt",
  "fonts/IBMPlexMono-OFL.txt",
  "fonts/InstrumentSans-OFL.txt",
  "webm-muxer-MIT.txt",
  "mp4-muxer-MIT.txt",
]) {
  if (!existsSync(join(dist, "licenses", f))) fail.push(`missing licenses/${f} in dist`);
}

// 5. the muxers' shipped ESM builds (what Vite bundles) make no network call
for (const m of ["webm-muxer/build/webm-muxer.mjs", "mp4-muxer/build/mp4-muxer.mjs"]) {
  const src = readFileSync(join(app, "node_modules", m), "utf8");
  const hit = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts)\b/.exec(src);
  if (hit) fail.push(`${m} references network API ${hit[1]}`);
}

if (fail.length) {
  for (const f of fail) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log("check-dist: OK");
