// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// PNG-sequence ZIP — the universal alpha path (04 §4, D-049/D-063). Straight alpha (canvas PNGs are
// unassociated), `name_0001.png` from a settable start number (role 10), STORE ZIP written by zip.ts to a folder
// the user granted (File System Access, streamed) or held in memory under a measured ceiling (MC-D-002). Every
// refusal happens before frame 0, with frames × sampled size stated. Cancel aborts the stream and removes the file.
import { ExportCancelled } from "./encoder";
import { type Sink, ZipWriter, memorySink, planZip } from "./zip";

export class ExportRefused extends Error {}

const MB = 1024 * 1024;
// MC-D-002: this 16 GB cloud host's renderer held 7,680 MB of export-sized buffers before crashing; the export
// holds its chunks and the final Blob at once (×2); halved again for a machine with half the memory → 240 MB per
// GB the browser reports (navigator.deviceMemory, which Chrome caps at 8). Re-measure on the reference laptop.
const MB_PER_GB = 240;

export function inMemoryCeiling(deviceMemoryGB?: number): number {
  return Math.min(deviceMemoryGB ?? 4, 8) * MB_PER_GB * MB;
}

export function frameName(name: string, n: number, start: number, total: number): string {
  const pad = Math.max(4, String(start + total - 1).length);
  return `${name}_${String(start + n).padStart(pad, "0")}.png`;
}

const fmt = (bytes: number) => Math.round(bytes / MB).toLocaleString("en-US");

export interface PngSeqJob {
  frames: number;
  name: string;
  startNumber: number;
  ceiling: number;
  render: (n: number) => Promise<Uint8Array>;
  signal?: AbortSignal;
  onProgress?: (frame: number, total: number) => void;
}

export type PngSeqTarget =
  | { kind: "memory" }
  | { kind: "folder"; dir: FileSystemDirectoryHandle; filename: string };

export interface PngSeqResult {
  frames: number;
  bytes: number;
  estimate: number;
  blob?: Blob;
}

// Size estimate: five frames sampled across the sequence (they differ — the ticker, bar lengths, the ground).
export async function estimate(job: Pick<PngSeqJob, "frames" | "name" | "startNumber" | "render">) {
  const picks = [...new Set([0, 1, 2, 3, 4].map((i) => Math.round((i * (job.frames - 1)) / 4)))];
  let sum = 0;
  for (const n of picks) sum += (await job.render(n)).length;
  const perFrame = Math.ceil(sum / picks.length);
  const nameLength = new TextEncoder().encode(
    frameName(job.name, 0, job.startNumber, job.frames),
  ).length;
  return { perFrame, total: planZip(job.frames, perFrame, nameLength) };
}

export async function writePngSequence(
  job: PngSeqJob,
  target: PngSeqTarget,
): Promise<PngSeqResult> {
  const est = await estimate(job); // throws ZipLimitError for ZIP32 overflows, before frame 0
  if (target.kind === "memory" && est.total > job.ceiling) {
    throw new ExportRefused(
      `${job.frames} frames × ~${Math.round(est.perFrame / 1024).toLocaleString("en-US")} KB ≈ ${fmt(est.total)} MB — over the in-memory ceiling of ${fmt(job.ceiling)} MB; choose a folder to stream to, or shorten the export`,
    );
  }

  let sink: Sink;
  let mem: ReturnType<typeof memorySink> | null = null;
  let writable: FileSystemWritableFileStream | null = null;
  if (target.kind === "memory") {
    mem = memorySink();
    sink = mem;
  } else {
    const handle = await target.dir.getFileHandle(target.filename, { create: true });
    writable = await handle.createWritable();
    const w = writable;
    sink = { write: async (c) => w.write(c as unknown as FileSystemWriteChunkType) };
  }

  const zip = new ZipWriter(sink);
  let bytes = 0;
  try {
    for (let n = 0; n < job.frames; n++) {
      if (job.signal?.aborted) throw new ExportCancelled("export cancelled");
      const png = await job.render(n);
      await zip.add(frameName(job.name, n, job.startNumber, job.frames), png);
      bytes += png.length;
      job.onProgress?.(n + 1, job.frames);
    }
    await zip.finish();
    if (writable) await writable.close();
  } catch (e) {
    if (writable && target.kind === "folder") {
      await writable.abort().catch(() => {});
      await target.dir.removeEntry(target.filename).catch(() => {});
    }
    throw e;
  }
  return {
    frames: job.frames,
    bytes: mem ? mem.size() : bytes,
    estimate: est.total,
    blob: mem ? mem.blob("application/zip") : undefined,
  };
}

// Browser renderer: frame n through the same drawAt the preview and video export use, as a PNG.
export function pngRenderer(
  spec: import("../engine/frameLoop").FrameSpec,
  drawAt: typeof import("../engine/frameLoop").drawAt,
) {
  const canvas = new OffscreenCanvas(spec.width, spec.height);
  // software raster, as the video encoder and the golden-frame harness draw (S9)
  const ctx = canvas.getContext("2d", { alpha: true, willReadFrequently: true })!;
  return async (n: number) => {
    drawAt(ctx, spec, n);
    return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  };
}
