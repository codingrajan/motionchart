// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Contrast ledger for the default dark palette on the S1 fixture (D-025/D-028, MC-D-004 Q2): the set's
// worst pair, the worst pair that actually touches on screen, the drawn order at the golden mid
// frame, and every member vs the shipped ground. UPDATE_LEDGER=1 rewrites the evidence file; without
// it the committed ledger must equal what the code computes, so it can never go stale.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "../data/barRace";
import { contrast, ledger, oklabDistance } from "./contrast";
import { DARK_GROUND, DEEP, INK, LIGHT, LIGHT_GROUND, MID, type Variant } from "./palette";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const EVIDENCE = resolve(__dirname, "../../../../docs/motionchart/evidence");
const tl = buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG);
const names = BAR_RACE_FIXTURE.series.map((s) => s.name);
const r = (x: number) => x.toFixed(2);

// pairs that touch on screen: both inside the six slots and < 1.5 slots apart, sampled at 30 fps
const touching = new Map<string, number>();
const touchFrames = new Map<string, number[]>();
for (let n = 0; n < 1800; n++) {
  const bars = tl.seek(n / 30).bars;
  for (const a of bars) {
    for (const b of bars) {
      if (a.index < b.index && a.rank < 6 && b.rank < 6 && Math.abs(a.rank - b.rank) < 1.5) {
        const k = `${a.index}-${b.index}`;
        touching.set(k, (touching.get(k) ?? 0) + 1);
        if (!touchFrames.has(k)) touchFrames.set(k, []);
        touchFrames.get(k)!.push(n);
      }
    }
  }
}
// consecutive frame numbers → "a–b, c–d" (MC-E-002 ruling: the worst touching pair is reported with its frames)
function ranges(frames: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j]! + 1) j++;
    out.push(i === j ? `${frames[i]}` : `${frames[i]}–${frames[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}
function ledgerMd(variant: Variant, title: string): { md: string; worstGround: number } {
  const ground = variant === "dark" ? DARK_GROUND : LIGHT_GROUND;
  const colors = tl.colorsFor(variant);
  const sw = names.map((name, i) => ({ name, hex: colors[i]! }));
  const tiers =
    variant === "dark"
      ? `light ${LIGHT.join(" ")} · deep ${DEEP.join(" ")}`
      : `mid ${MID.join(" ")} · ink ${INK.join(" ")}`;
  const occ = [...touching.entries()].map(([k, frames]) => {
    const [a, b] = k.split("-").map(Number) as [number, number];
    return { a, b, frames, ratio: contrast(sw[a]!.hex, sw[b]!.hex) };
  });
  occ.sort((x, y) => x.ratio - y.ratio);
  const set = ledger(sw, ground);
  const mid = [...tl.seek(900 / 30).bars].sort((a, b) => a.rank - b.rank).slice(0, 6);
  const hex = (i: number) => colors[i]!;
  const md = [
    title,
    "",
    `Ground ${ground}. Palette: ${tiers}. Assignment by max-cut over on-screen adjacency (MC-D-004 Q2); a series keeps its slot on either ground.`,
    "",
    "| series | colour | vs ground |",
    "|---|---|---|",
    ...sw.map((s) => `| ${s.name} | ${s.hex} | ${r(contrast(s.hex, ground))}:1 |`),
    "",
    `**Worst member vs ground:** ${set.worstGround.name} ${r(set.worstGround.ratio)}:1.`,
    "",
    `**Worst pair in the set (abstract):** ${set.worstPair.names.join(" / ")} ${r(set.worstPair.ratio)}:1.`,
    "",
    `**Worst pair that actually touches on screen** (both in the six slots, < 1.5 slots apart, any of 1,800 frames @30): ${names[occ[0]!.a]} / ${names[occ[0]!.b]} ${r(occ[0]!.ratio)}:1 over ${occ[0]!.frames} frames @30: ${ranges(touchFrames.get(`${occ[0]!.a}-${occ[0]!.b}`)!)}.`,
    "",
    "Touching pairs, worst first:",
    "",
    "| pair | ratio | frames touching |",
    "|---|---|---|",
    ...occ.map((o) => `| ${names[o.a]} / ${names[o.b]} | ${r(o.ratio)}:1 | ${o.frames} |`),
    "",
    "**Drawn order at frame 900 @30 (golden mid), top six, adjacent ratios:**",
    "",
    mid
      .map((b, i) =>
        i === 0
          ? `${b.name} ${hex(b.index)}`
          : `— ${r(contrast(hex(mid[i - 1]!.index), hex(b.index)))}:1 — ${b.name} ${hex(b.index)}`,
      )
      .join(" "),
    "",
    "**Same-tier pairs in OKLab** (the amended rule's unit: ≥ 0.08, and separated by the 4 px channel when touching), closest first:",
    "",
    "| tier | pair | ΔE_OK |",
    "|---|---|---|",
    ...(variant === "dark"
      ? ([
          ["light", LIGHT],
          ["deep", DEEP],
        ] as const)
      : ([
          ["mid", MID],
          ["ink", INK],
        ] as const)
    )
      .flatMap(([tier, set]) =>
        set.flatMap((a, i) =>
          set.slice(i + 1).map((b) => ({ tier, pair: `${a} / ${b}`, d: oklabDistance(a, b) })),
        ),
      )
      .sort((p, q) => p.d - q.d)
      .map((x) => `| ${x.tier} | ${x.pair} | ${x.d.toFixed(3)} |`),
    "",
    "Colour rule (03 §5 as amended by the MC-E-002 ruling, 2026-09-27): every member ≥ 3:1 against its ground; every cross-tier pair ≥ 3:1; every same-tier pair ≥ 0.08 OKLab and separated by the 4 px knockout channel when touching (real transparency, never ground paint). Grey is reserved for an Others bucket and is not one of the ten.",
    "",
  ].join("\n");
  return { md, worstGround: set.worstGround.ratio };
}

// evidence/s3/contrast-ledger.md is the S3 round-1 record (palette at 6d5c674) and is no longer tied to the code; the
// round-2 ledgers live in evidence/s3-r2/ (MC-E-002 ruling), rendered from the same commit as its frames.
const FILES: [string, Variant, string][] = [
  [
    "s3-r2/contrast-ledger-dark.md",
    "dark",
    "# S3 round 2 — contrast ledger, dark ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)",
  ],
  [
    "s3-r2/contrast-ledger-light.md",
    "light",
    "# S3 round 2 — contrast ledger, light ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)",
  ],
  [
    "m1/contrast-ledger-dark.md",
    "dark",
    "# M1 — contrast ledger, dark ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)",
  ],
  [
    "m1/contrast-ledger-light.md",
    "light",
    "# M1 — contrast ledger, light ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)",
  ],
];
const out = FILES.map(([f, v, title]) => ({ file: resolve(EVIDENCE, f), ...ledgerMd(v, title) }));

if (process.env.UPDATE_LEDGER === "1") for (const o of out) writeFileSync(o.file, o.md);

describe("contrast ledgers (evidence/s3-r2 and evidence/m1, dark + light)", () => {
  for (const o of out) {
    it(`${o.file.split("evidence/")[1]} equals what the palette and timeline compute`, () => {
      expect(existsSync(o.file)).toBe(true);
      expect(readFileSync(o.file, "utf8")).toBe(o.md);
    });
    it(`${o.file.split("evidence/")[1]}: every member clears 3:1 against its ground`, () => {
      expect(o.worstGround).toBeGreaterThanOrEqual(3);
    });
  }
});
