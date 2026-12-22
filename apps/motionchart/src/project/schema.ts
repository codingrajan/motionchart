// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// .mchart project file (04 §2; 05 "malicious .mchart"; S8, MC-D-014). Versioned JSON checked by hand — no eval, no
// dependency. A file is accepted whole or refused whole: an unknown field, a missing one, a wrong type or an out-of-range
// value refuses it, and a newer version is refused before anything else is read (02-ux §5: no partial load).
// The data travels as the CSV text itself and is re-mapped on load, so a loaded project and a pasted one take one path.
// Versions: 1 (S8); 2 (S9) adds layout.aspect — a version-1 file migrates (aspect 16:9); 3 (S11) adds archetype — a
// version-2 file migrates (bar race). A newer one is refused.
import { FPS_SET } from "../engine/timecode";

export const MCHART_VERSION = 3;
const CSV_CAP = 20 * 1024 * 1024;
const TEXT_CAP = 300;

export type CanvasMode = "transparent" | "solid" | "none";
export type MotionPreset = "broadcast" | "snappy" | "documentary";
export type AspectPreset = "16:9" | "9:16" | "1:1";
export type Archetype = "bar-race" | "line-reveal";
// Aspects each archetype's layout contract covers (line reveal: 16:9 until S16, MC-D-019).
export const ARCHETYPE_ASPECTS: Record<Archetype, readonly AspectPreset[]> = {
  "bar-race": ["16:9", "9:16", "1:1"],
  "line-reveal": ["16:9"],
};
export const ASPECT_SIZE: Record<AspectPreset, readonly [number, number]> = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
};

export interface Project {
  format: "mchart";
  version: number;
  name: string;
  data: { source: { kind: "sample" | "paste" | "file" | "sheets"; name: string }; csv: string };
  removed: string[]; // series names left out of the chart (their colours stay registered)
  registry: Record<string, string>; // series name → colour (data/registry.ts)
  text: { title: string; subtitle: string; source: string };
  canvas: { mode: CanvasMode; variant: "dark" | "light"; ticker: boolean; checker: boolean };
  motion: { preset: MotionPreset; duration: number };
  timeline: { fps: string; holdIn: number; holdOut: number; loop: boolean };
  layout: { aspect: AspectPreset };
  archetype: Archetype;
}

export type Parsed =
  | { ok: true; project: Project }
  | { ok: false; kind: "newer" | "not-mchart" | "malformed"; message: string };

export function defaultProject(sampleCsv: string): Project {
  return {
    format: "mchart",
    version: MCHART_VERSION,
    name: "untitled-race",
    data: { source: { kind: "sample", name: "Sample · synthetic race" }, csv: sampleCsv },
    removed: [],
    registry: {},
    text: {
      title: "Synthetic bar race",
      subtitle: "arbitrary units · 2006–2025 · synthetic data",
      source: "SYNTHETIC · MOTIONCHART FIXTURE",
    },
    canvas: { mode: "solid", variant: "dark", ticker: true, checker: true },
    motion: { preset: "broadcast", duration: 60 },
    timeline: { fps: "30", holdIn: 1.5, holdOut: 1.5, loop: true },
    layout: { aspect: "16:9" },
    archetype: "bar-race",
  };
}

export function serializeProject(p: Project): string {
  return JSON.stringify(p, null, 2);
}

class Bad extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.getPrototypeOf(v) === Object.prototype;

function obj(v: unknown, path: string, keys: readonly string[]): Obj {
  if (!isObj(v)) throw new Bad(`${path} is not an object`);
  for (const k of Object.keys(v))
    if (!keys.includes(k)) throw new Bad(`unknown field ${path}.${k}`);
  for (const k of keys) if (!Object.hasOwn(v, k)) throw new Bad(`missing ${path}.${k}`);
  return v;
}
function str(v: unknown, path: string, cap = TEXT_CAP): string {
  if (typeof v !== "string" || v.length > cap) throw new Bad(`${path} is not text`);
  return v;
}
function num(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
    throw new Bad(`${path} is not a number from ${min} to ${max}`);
  return v;
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") throw new Bad(`${path} is not true/false`);
  return v;
}
function oneOf<T extends string>(v: unknown, path: string, set: readonly T[]): T {
  if (!set.includes(v as T)) throw new Bad(`${path} is not one of ${set.join(", ")}`);
  return v as T;
}

const TOP = [
  "format",
  "version",
  "name",
  "data",
  "removed",
  "registry",
  "text",
  "canvas",
  "motion",
  "timeline",
];
const TOP_V2 = [...TOP, "layout"];
const TOP_V3 = [...TOP_V2, "archetype"];

export function parseProject(text: string): Parsed {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    j = undefined;
  }
  if (!isObj(j) || j.format !== "mchart")
    return {
      ok: false,
      kind: "not-mchart",
      message: "This isn't a Motionchart project file — nothing was loaded.",
    };
  if (typeof j.version === "number" && Number.isInteger(j.version) && j.version > MCHART_VERSION)
    return {
      ok: false,
      kind: "newer",
      message: `Made with a newer Motionchart (file version ${j.version}; this one reads ${MCHART_VERSION}) — nothing was loaded.`,
    };
  try {
    if (j.version !== 1 && j.version !== 2 && j.version !== MCHART_VERSION)
      throw new Bad(`version ${String(j.version)} is not 1, 2 or ${MCHART_VERSION}`);
    // migrate v1 → v2: the only change is layout.aspect, and every v1 project was 16:9;
    // v2 → v3: the only change is archetype, and every v2 project was a bar race
    const t =
      j.version === 1
        ? { ...obj(j, "file", TOP), layout: { aspect: "16:9" }, archetype: "bar-race" }
        : j.version === 2
          ? { ...obj(j, "file", TOP_V2), archetype: "bar-race" }
          : obj(j, "file", TOP_V3);
    const data = obj(t.data, "data", ["source", "csv"]);
    const source = obj(data.source, "data.source", ["kind", "name"]);
    if (!Array.isArray(t.removed)) throw new Bad("removed is not a list");
    const reg = obj(t.registry, "registry", Object.keys(t.registry as Obj));
    const registry: Record<string, string> = {};
    for (const [k, v] of Object.entries(reg)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype")
        throw new Bad(`registry key ${k}`);
      if (typeof v !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(v))
        throw new Bad(`registry colour for ${k} is not #RRGGBB`);
      registry[str(k, "registry key")] = v;
    }
    const text2 = obj(t.text, "text", ["title", "subtitle", "source"]);
    const canvas = obj(t.canvas, "canvas", ["mode", "variant", "ticker", "checker"]);
    const motion = obj(t.motion, "motion", ["preset", "duration"]);
    const tl = obj(t.timeline, "timeline", ["fps", "holdIn", "holdOut", "loop"]);
    const layout = obj(t.layout, "layout", ["aspect"]);
    const project: Project = {
      format: "mchart",
      version: MCHART_VERSION,
      name: str(t.name, "name"),
      data: {
        source: {
          kind: oneOf(source.kind, "data.source.kind", [
            "sample",
            "paste",
            "file",
            "sheets",
          ] as const),
          name: str(source.name, "data.source.name"),
        },
        csv: str(data.csv, "data.csv", CSV_CAP),
      },
      removed: t.removed.map((s, i) => str(s, `removed[${i}]`)),
      registry,
      text: {
        title: str(text2.title, "text.title"),
        subtitle: str(text2.subtitle, "text.subtitle"),
        source: str(text2.source, "text.source"),
      },
      canvas: {
        mode: oneOf(canvas.mode, "canvas.mode", ["transparent", "solid", "none"] as const),
        variant: oneOf(canvas.variant, "canvas.variant", ["dark", "light"] as const),
        ticker: bool(canvas.ticker, "canvas.ticker"),
        checker: bool(canvas.checker, "canvas.checker"),
      },
      motion: {
        preset: oneOf(motion.preset, "motion.preset", [
          "broadcast",
          "snappy",
          "documentary",
        ] as const),
        duration: num(motion.duration, "motion.duration", 10, 180),
      },
      timeline: {
        fps: oneOf(
          tl.fps,
          "timeline.fps",
          FPS_SET.map((o) => o.id),
        ),
        holdIn: num(tl.holdIn, "timeline.holdIn", 0, 10),
        holdOut: num(tl.holdOut, "timeline.holdOut", 0, 10),
        loop: bool(tl.loop, "timeline.loop"),
      },
      layout: {
        aspect: oneOf(layout.aspect, "layout.aspect", ["16:9", "9:16", "1:1"] as const),
      },
      archetype: oneOf(t.archetype, "archetype", ["bar-race", "line-reveal"] as const),
    };
    if (!ARCHETYPE_ASPECTS[project.archetype].includes(project.layout.aspect))
      throw new Bad(`layout.aspect ${project.layout.aspect}: line reveal is 16:9 only`);
    return { ok: true, project };
  } catch (e) {
    if (!(e instanceof Bad)) throw e;
    return {
      ok: false,
      kind: "malformed",
      message: `This project file is damaged (${e.message}) — nothing was loaded.`,
    };
  }
}
