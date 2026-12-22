// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// The editor (S8) plus the evidence harness the headless scripts and e2e specs drive through window.__mc.
import uiLatin600 from "@fontsource/instrument-sans/files/instrument-sans-latin-600-normal.woff2?url";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BAR_RACE_FIXTURE, type BarRaceData, DOUBLE_CROSS_FIXTURE } from "./data/barRace";
import { LINE_BUNCHED_FIXTURE } from "./data/lineFixtures";
import { parseInWorker } from "./data/parseClient";
import { fontGate } from "./engine/fonts";
import { type FrameSpec, drawAt, renderFrames, specDuration } from "./engine/frameLoop";
import { frameCount } from "./engine/frames";
import { GOLDEN_FPS, goldenPoints } from "./engine/goldenPoints";
import { LINE_CFG, buildLineReveal } from "./engine/lineReveal";
import type { Variant } from "./engine/palette";
import { type Ground, LAYOUTS, aspectOf } from "./engine/render";
import { DEFAULT_CFG, buildTimeline } from "./engine/timeline";
import { buildEncoderConfig, exportMp4, exportWebm } from "./export/encoder";
import { inMemoryCeiling, pngRenderer, writePngSequence } from "./export/pngseq";
import { Editor } from "./ui/Editor";
import "./ui/ui-fonts.css";

const W = 1920;
const H = 1080;
const FPS = 30;
const BITRATE = 2_000_000;
const OPAQUE_GROUND = "#0B0B0E";
const LIGHT_GROUND = "#F5F4F0";

function download(blob: Blob, filename: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function probe() {
  const spec = { width: W, height: H, fps: FPS, bitrate: BITRATE };
  const alpha = await VideoEncoder.isConfigSupported(buildEncoderConfig({ ...spec, alpha: true }));
  const opaque = await VideoEncoder.isConfigSupported(
    buildEncoderConfig({ ...spec, alpha: false }),
  );
  return {
    userAgent: navigator.userAgent,
    alphaKeep: { supported: alpha.supported, config: alpha.config },
    alphaDiscard: { supported: opaque.supported, config: opaque.config },
  };
}

async function exportFile(opts: { alpha: boolean; filename: string }) {
  // D-049/D-063: neither video container carries alpha until the WASM spike is priced; the PNG sequence is
  // the alpha deliverable.
  if (opts.alpha)
    return { refused: "WebM carries no alpha here — the PNG sequence is the alpha path" };
  await fontGate();
  const ground: Ground = OPAQUE_GROUND;
  const res = await exportWebm({
    timeline: buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG),
    text: BAR_RACE_FIXTURE,
    width: W,
    height: H,
    fps: FPS,
    bitrate: BITRATE,
    ground,
    keyframeEvery: FPS * 2,
  });
  download(new Blob([res.buffer], { type: "video/webm" }), opts.filename);
  return {
    filename: opts.filename,
    bytes: res.buffer.byteLength,
    frames: res.frames,
    encodeMs: res.encodeMs,
    ground,
    config: res.config,
  };
}

// Evidence harness (S6): a short clip through the real export path, returned as base64 for container checks.
interface ClipOpts {
  format: "webm" | "mp4";
  seconds: number;
  fps: number;
  ground: string;
  variant?: Variant;
  bitrate: number;
}
function clipSpec(o: ClipOpts) {
  const cfg = {
    ...DEFAULT_CFG,
    duration: o.seconds,
    holdStart: o.seconds / 4,
    holdEnd: o.seconds / 4,
  };
  return {
    timeline: buildTimeline(BAR_RACE_FIXTURE, cfg),
    text: BAR_RACE_FIXTURE,
    width: W,
    height: H,
    fps: o.fps,
    bitrate: o.bitrate,
    ground: o.ground,
    variant: o.variant,
    keyframeEvery: 30,
  };
}
async function exportClip(o: ClipOpts & { cancelAt?: number }) {
  await fontGate();
  const ctrl = new AbortController();
  const spec = {
    ...clipSpec(o),
    signal: ctrl.signal,
    onProgress: (n: number) => {
      if (o.cancelAt !== undefined && n >= o.cancelAt) ctrl.abort();
    },
  };
  const res = await (o.format === "webm" ? exportWebm : exportMp4)(spec);
  const bytes = new Uint8Array(res.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    b64: btoa(bin),
    frames: res.frames,
    durationUs: res.durationUs,
    encodeMs: res.encodeMs,
    encoderColorSpace: res.encoderColorSpace,
    declared: res.declared,
    codec: res.config.codec,
  };
}
// Pixels of frame n as the source canvas drew them, at the given points.
async function sourceSamples(o: ClipOpts, n: number, pts: [number, number][]) {
  await fontGate();
  const c = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;
  drawAt(c, clipSpec(o), n);
  return pts.map(([x, y]) => Array.from(c.getImageData(x, y, 1, 1).data.slice(0, 3)));
}
// PNG-sequence harness (S6): to memory or to an OPFS folder (the same FileSystemDirectoryHandle API a granted
// folder gives), optionally cancelled at frame `cancelAt`.
async function exportPngSeqClip(o: {
  seconds: number;
  fps: number;
  ground: string;
  variant?: Variant;
  target: "memory" | "opfs";
  cancelAt?: number;
  startNumber?: number;
}) {
  await fontGate();
  const spec = clipSpec({ format: "webm", bitrate: 0, ...o });
  const total = frameCount(specDuration(spec), o.fps);
  const ctrl = new AbortController();
  const render = pngRenderer(spec, drawAt);
  const job = {
    frames: total,
    name: "project",
    startNumber: o.startNumber ?? 1,
    ceiling: inMemoryCeiling((navigator as unknown as { deviceMemory?: number }).deviceMemory),
    render: async (n: number) => {
      if (o.cancelAt !== undefined && n === o.cancelAt) ctrl.abort();
      return render(n);
    },
    signal: ctrl.signal,
  };
  const dir = await navigator.storage.getDirectory();
  try {
    const r =
      o.target === "memory"
        ? await writePngSequence(job, { kind: "memory" })
        : await writePngSequence(job, { kind: "folder", dir, filename: "project.zip" });
    const blob = r.blob ?? (await (await dir.getFileHandle("project.zip")).getFile());
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return {
      ok: true as const,
      frames: r.frames,
      estimate: r.estimate,
      size: bytes.length,
      ceiling: job.ceiling,
      b64: btoa(bin),
    };
  } catch (e) {
    const names: string[] = [];
    for await (const k of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      names.push(k);
    return {
      ok: false as const,
      error: `${(e as Error).name}: ${(e as Error).message}`,
      opfsFiles: names,
    };
  }
}

// Decode an exported file in <video> (the browser converts with the file's own colour tags) and sample it.
async function decodeSamples(b64: string, mime: string, t: number, pts: [number, number][]) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const v = document.createElement("video");
  v.muted = true;
  v.src = URL.createObjectURL(new Blob([bytes], { type: mime }));
  await new Promise((r, j) => {
    v.onloadeddata = r;
    v.onerror = () => j(new Error(`video error ${v.error?.code}`));
  });
  v.currentTime = t;
  await new Promise((r) => {
    v.onseeked = r;
  });
  const c = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;
  c.drawImage(v, 0, 0, W, H);
  return {
    duration: v.duration,
    width: v.videoWidth,
    height: v.videoHeight,
    samples: pts.map(([x, y]) => Array.from(c.getImageData(x, y, 1, 1).data.slice(0, 3))),
  };
}

async function pngFrame(n: number, filename: string) {
  await fontGate();
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext("2d", { alpha: true })!;
  drawAt(ctx, frameSpec(FPS, "transparent"), n);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  download(blob, filename);
  return { filename, frame: n, bytes: blob.size };
}

function frameSpec(fps: number, ground: Ground): FrameSpec {
  return {
    timeline: buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG),
    fps,
    width: W,
    height: H,
    ground,
    text: BAR_RACE_FIXTURE,
  };
}

// Evidence harness: one frame as a PNG data URL (for screenshots and pixel audits).
async function framePng(
  n: number,
  fps: number,
  ground: Ground,
  ticker?: boolean,
  variant?: Variant,
  width = W,
  height = H,
  text?: { title: string; subtitle?: string; source?: string },
) {
  await fontGate();
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { alpha: true })!;
  const base = frameSpec(fps, ground);
  drawAt(ctx, { ...base, ticker, variant, width, height, text: text ?? base.text }, n);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/png;base64,${btoa(bin)}`;
}

async function pixelSha(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
  const px = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  const digest = await crypto.subtle.digest("SHA-256", px);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Golden-frame harness (04 §3, S2): per golden point, the pixels the export loop produces
// (renderFrames on an OffscreenCanvas, as exportWebm runs it) and the pixels the preview path
// produces (drawAt on an HTMLCanvasElement, as the stage draws), both hashed.
async function goldenHashes() {
  await fontGate();
  const out: Record<string, { export: string; preview: string }> = {};
  for (const fps of GOLDEN_FPS) {
    const fpsKey = Number.isInteger(fps) ? String(fps) : fps.toFixed(3);
    const combos: [string, string, number, number][] = [
      ...["transparent", OPAQUE_GROUND, LIGHT_GROUND].map(
        (g) => ["", g, W, H] as [string, string, number, number],
      ),
      // S9 aspects (keys as in golden.test.ts)
      ...(["transparent", OPAQUE_GROUND] as const).flatMap((g) => [
        ["@9x16", g, 1080, 1920] as [string, string, number, number],
        ["@1x1", g, 1080, 1080] as [string, string, number, number],
      ]),
    ];
    for (const [akey, ground, w, h] of combos) {
      const spec = { ...frameSpec(fps, ground), width: w, height: h };
      const pts = Object.entries(goldenPoints(DEFAULT_CFG.duration, fps));
      // as exportWebm draws: an alpha, software-raster offscreen canvas
      const exp = new OffscreenCanvas(w, h).getContext("2d", {
        alpha: true,
        willReadFrequently: true,
      })!;
      const exportSha = new Map<number, string>();
      for (const n of renderFrames(exp, spec)) {
        if (pts.some(([, p]) => p === n)) exportSha.set(n, await pixelSha(exp));
      }
      const el = document.createElement("canvas");
      el.width = w;
      el.height = h;
      const pre = el.getContext("2d", { willReadFrequently: true })!;
      for (const [k, n] of pts) {
        drawAt(pre, spec, n);
        out[`bar-race${akey}@${fpsKey}fps/${k}/${ground}`] = {
          export: exportSha.get(n)!,
          preview: await pixelSha(pre),
        };
      }
    }
  }
  return out;
}

// S11 line reveal, pixel layer: the draw-call suite's 36 keys (lineGolden.test.ts), export loop vs preview path.
function lineSpec(data: BarRaceData, fps: number, ground: string): FrameSpec {
  const timeline = buildTimeline(data, DEFAULT_CFG);
  return {
    timeline,
    line: buildLineReveal(data, LINE_CFG, timeline.slots),
    fps,
    width: W,
    height: H,
    ground,
    text: data,
  };
}
async function lineGoldenHashes() {
  await fontGate();
  const out: Record<string, { export: string; preview: string }> = {};
  for (const [name, data] of [
    ["bunched", LINE_BUNCHED_FIXTURE],
    ["s1", BAR_RACE_FIXTURE],
  ] as const) {
    for (const fps of GOLDEN_FPS) {
      const fpsKey = Number.isInteger(fps) ? String(fps) : fps.toFixed(3);
      for (const ground of ["transparent", OPAQUE_GROUND, LIGHT_GROUND]) {
        const spec = lineSpec(data, fps, ground);
        const pts = Object.entries(goldenPoints(specDuration(spec), fps));
        const exp = new OffscreenCanvas(W, H).getContext("2d", {
          alpha: true,
          willReadFrequently: true,
        })!;
        const exportSha = new Map<number, string>();
        for (const n of renderFrames(exp, spec)) {
          if (pts.some(([, p]) => p === n)) exportSha.set(n, await pixelSha(exp));
        }
        const el = document.createElement("canvas");
        el.width = W;
        el.height = H;
        const pre = el.getContext("2d", { willReadFrequently: true })!;
        for (const [k, n] of pts) {
          drawAt(pre, spec, n);
          out[`line-reveal/${name}@${fpsKey}fps/${k}/${ground}`] = {
            export: exportSha.get(n)!,
            preview: await pixelSha(pre),
          };
        }
      }
    }
  }
  return out;
}

// Value-gutter pixel audit (S9): frames at the aspect's size on the dark ground; inside the bars box, the strip right of
// title-safe (x ≥ 95 % of width) must be pure ground. The control strip just inside it (90–95 %) must carry value pixels on
// some frames — a probe that could never see a value there could never see one cross.
async function gutterAudit(w: number, h: number, frames: number[]) {
  await fontGate();
  const c = new OffscreenCanvas(w, h).getContext("2d", { alpha: true, willReadFrequently: true })!;
  const spec = { ...frameSpec(FPS, OPAQUE_GROUND), width: w, height: h };
  const L = LAYOUTS[aspectOf(w, h)];
  const y0 = Math.floor(h * L.boxTop);
  const y1 = Math.ceil(h * (L.boxTop + L.boxH));
  const count = (x0: number, x1: number) => {
    const px = c.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4)
      if (px[i] !== 0x0b || px[i + 1] !== 0x0b || px[i + 2] !== 0x0e || px[i + 3] !== 255) n++;
    return n;
  };
  const out: { frame: number; beyondSafe: number; control: number }[] = [];
  for (const n of frames) {
    drawAt(c, spec, n);
    out.push({
      frame: n,
      beyondSafe: count(Math.floor(w * 0.95), w),
      control: count(Math.floor(w * 0.9), Math.floor(w * 0.95)),
    });
  }
  return out;
}

// S3 round-2 evidence (MC-E-002 ruling): one frame of either fixture at any size and ground, optionally composited over
// the AE checker (the preview device, never exported) — and a short WebM of a window of the 60 s timeline, encoded by the
// real export path, for judging the one-frame exchange in motion.
interface EvidenceOpts {
  fps: number;
  ground: Ground;
  width?: number;
  height?: number;
  fixture?: "s1" | "double-cross" | "bunched";
  archetype?: "bar-race" | "line-reveal";
  overChecker?: boolean;
  over?: "white" | "black"; // a flat plate under a transparent frame (the composite an editor makes)
  ticker?: boolean;
  variant?: Variant;
}
const fixtureData = (f?: EvidenceOpts["fixture"]) =>
  f === "double-cross"
    ? DOUBLE_CROSS_FIXTURE
    : f === "bunched"
      ? LINE_BUNCHED_FIXTURE
      : BAR_RACE_FIXTURE;
function evidenceSpec(o: EvidenceOpts): FrameSpec {
  const data = fixtureData(o.fixture);
  if (o.archetype === "line-reveal") {
    return {
      ...lineSpec(data, o.fps, o.ground),
      width: o.width ?? W,
      height: o.height ?? H,
      ticker: o.ticker,
      variant: o.variant,
    };
  }
  return {
    timeline: buildTimeline(data, DEFAULT_CFG),
    fps: o.fps,
    width: o.width ?? W,
    height: o.height ?? H,
    ground: o.ground,
    text: data,
    ticker: o.ticker,
    variant: o.variant,
  };
}
async function evidenceFrame(n: number, o: EvidenceOpts) {
  await fontGate();
  const spec = evidenceSpec(o);
  const frame = new OffscreenCanvas(spec.width, spec.height);
  drawAt(frame.getContext("2d", { alpha: true, willReadFrequently: true })!, spec, n);
  let out = frame;
  if (o.over) {
    out = new OffscreenCanvas(spec.width, spec.height);
    const c = out.getContext("2d")!;
    c.fillStyle = o.over === "white" ? "#FFFFFF" : "#000000";
    c.fillRect(0, 0, spec.width, spec.height);
    c.drawImage(frame, 0, 0);
  } else if (o.overChecker) {
    out = new OffscreenCanvas(spec.width, spec.height);
    const c = out.getContext("2d")!;
    const sq = Math.round((spec.height * 32) / 1080);
    for (let y = 0; y < spec.height; y += sq)
      for (let x = 0; x < spec.width; x += sq) {
        c.fillStyle = ((x + y) / sq) % 2 === 0 ? "#9E9E9E" : "#787878";
        c.fillRect(x, y, sq, sq);
      }
    c.drawImage(frame, 0, 0);
  }
  const bytes = new Uint8Array(
    await (await out.convertToBlob({ type: "image/png" })).arrayBuffer(),
  );
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function evidenceClip(o: EvidenceOpts & { from: number; to: number }) {
  await fontGate();
  const spec = evidenceSpec(o);
  const full = spec.timeline;
  const t0 = o.from / o.fps;
  // the same timeline seen through a window: frame k of the clip is frame from + k of the full race
  const timeline = {
    ...full,
    duration: (o.to - o.from + 1) / o.fps,
    seek: (t: number) => full.seek(t0 + t),
  };
  // S11: a line reveal is windowed the same way
  const line = spec.line && {
    ...spec.line,
    duration: timeline.duration,
    seek: (t: number) => spec.line!.seek(t0 + t),
  };
  const res = await exportWebm({
    ...spec,
    timeline,
    line,
    bitrate: 12_000_000,
    keyframeEvery: Math.round(o.fps),
  });
  const bytes = new Uint8Array(res.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), frames: res.frames };
}

declare global {
  interface Window {
    __mc: {
      probe: typeof probe;
      exportFile: typeof exportFile;
      pngFrame: typeof pngFrame;
      goldenHashes: typeof goldenHashes;
      lineGoldenHashes: typeof lineGoldenHashes;
      framePng: typeof framePng;
      parseCsv: typeof parseInWorker;
      exportClip: typeof exportClip;
      sourceSamples: typeof sourceSamples;
      decodeSamples: typeof decodeSamples;
      exportPngSeqClip: typeof exportPngSeqClip;
      gutterAudit: typeof gutterAudit;
      evidenceFrame: typeof evidenceFrame;
      evidenceClip: typeof evidenceClip;
    };
  }
}
window.__mc = {
  probe,
  exportFile,
  pngFrame,
  goldenHashes,
  lineGoldenHashes,
  framePng,
  parseCsv: parseInWorker,
  exportClip,
  sourceSamples,
  decodeSamples,
  exportPngSeqClip,
  gutterAudit,
  evidenceFrame,
  evidenceClip,
};

// MC-D-015: one font preload, the UI face's latin-600 (26 of the mockup's 44 weight declarations). Injected here
// because Vite writes no font preload into index.html; the canvas faces load through the boot gate instead.
const preload = document.createElement("link");
preload.rel = "preload";
preload.as = "font";
preload.type = "font/woff2";
preload.crossOrigin = "anonymous";
preload.href = uiLatin600;
document.head.appendChild(preload);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Editor />
  </StrictMode>,
);
