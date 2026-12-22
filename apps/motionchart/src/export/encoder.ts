// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Export engine (04 §2, §4): one frame loop feeding VP9 → WebM and H.264 → MP4. Codec strings and levels derive
// from the render (D-028); colour is converted by our own BT.709 matrix and declared to match (S6).
import { type FrameSpec, renderFrames, specDuration } from "../engine/frameLoop";
import { frameCount, frameTimestampUs } from "../engine/frames";
import { patchSegmentDuration } from "./ebml";
import { createMp4Muxer } from "./mp4";
import { createWebmMuxer } from "./webm";
import { rgbaToI420 } from "./yuv";

// VP9 levels: [level, max luma picture size, max luma sample rate] (VP9 spec Annex A).
const VP9_LEVELS: ReadonlyArray<readonly [string, number, number]> = [
  ["10", 36_864, 829_440],
  ["11", 73_728, 2_764_800],
  ["20", 122_880, 4_608_000],
  ["21", 245_760, 9_216_000],
  ["30", 552_960, 20_736_000],
  ["31", 983_040, 36_864_000],
  ["40", 2_228_224, 83_558_400],
  ["41", 2_228_224, 160_432_128],
  ["50", 8_912_896, 311_951_360],
  ["51", 8_912_896, 588_251_136],
  ["52", 8_912_896, 1_176_502_272],
  ["60", 35_651_584, 1_176_502_272],
  ["61", 35_651_584, 2_353_004_544],
  ["62", 35_651_584, 4_706_009_088],
];

export function vp9CodecString(width: number, height: number, fps: number): string {
  const size = width * height;
  const rate = size * fps;
  const level = VP9_LEVELS.find(([, maxSize, maxRate]) => size <= maxSize && rate <= maxRate);
  if (!level) throw new RangeError(`no VP9 level fits ${width}x${height}@${fps}`);
  return `vp09.00.${level[0]}.08`;
}

// H.264 levels (Table A-1): [level_idc, MaxFS in macroblocks, MaxMBPS]. High profile (0x64).
const AVC_LEVELS: ReadonlyArray<readonly [number, number, number]> = [
  [0x1f, 3_600, 108_000],
  [0x20, 5_120, 216_000],
  [0x28, 8_192, 245_760],
  [0x29, 8_192, 245_760],
  [0x2a, 8_704, 522_240],
  [0x32, 22_080, 589_824],
  [0x33, 36_864, 983_040],
  [0x34, 36_864, 2_073_600],
];

export function avcCodecString(width: number, height: number, fps: number): string {
  const fs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const mbps = fs * fps;
  const level = AVC_LEVELS.find(([, maxFs, maxMbps]) => fs <= maxFs && mbps <= maxMbps);
  if (!level) throw new RangeError(`no H.264 level fits ${width}x${height}@${fps}`);
  return `avc1.6400${level[0].toString(16).padStart(2, "0")}`;
}

export interface EncodeSpec {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  alpha: boolean;
}

export interface ExportSpec extends Omit<EncodeSpec, "alpha">, FrameSpec {
  keyframeEvery: number;
  signal?: AbortSignal;
  onProgress?: (frame: number, total: number) => void;
}

export interface ExportResult {
  buffer: ArrayBuffer;
  config: VideoEncoderConfig;
  frames: number;
  durationUs: number;
  encodeMs: number;
  // what the encoder reported, and what the container declares (they must agree — decode-back proves it)
  encoderColorSpace: VideoColorSpaceInit | null;
  declared: VideoColorSpaceInit;
}

// 04 §4 / D-028: VP9 sRGB/709 full range; H.264 709 limited range. The frames are converted with exactly
// this matrix and range (yuv.ts), so the declaration describes the data.
export const COLOR: Record<"vp9" | "avc", VideoColorSpaceInit> = {
  vp9: { primaries: "bt709", transfer: "iec61966-2-1", matrix: "bt709", fullRange: true },
  avc: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
};

// Quality (04 §4): one control, bits per pixel per frame, so every resolution and frame rate gets the same
// density. The VP9/H.264 size estimate is its VBR ceiling — flat, still content comes in well under it.
export type Quality = "draft" | "standard" | "high";
const BPP: Record<Quality, number> = { draft: 0.03, standard: 0.1, high: 0.2 };

export function bitrateFor(q: Quality, width: number, height: number, fps: number): number {
  return Math.round(BPP[q] * width * height * fps);
}

export function videoSizeCeiling(bitrate: number, durationS: number): number {
  return Math.round((bitrate * durationS) / 8);
}

export class ExportCancelled extends Error {}
export class ExportUnsupported extends Error {}

interface Target {
  add(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void;
  finalize(): ArrayBuffer;
}

// Frame loop (D-018): t = n / fps → seek → draw → RGBA → BT.709 I420 → VideoFrame → encoder → muxer.
// Never sampled from rAF playback. The ground must be solid: neither container carries alpha (D-049/D-063).
async function encode(
  spec: ExportSpec,
  config: VideoEncoderConfig,
  declared: VideoColorSpaceInit,
  target: Target,
): Promise<Omit<ExportResult, "buffer">> {
  const { width, height, fps } = spec;
  if (spec.ground === "transparent")
    throw new RangeError("video exports render over a solid ground");
  const canvas = new OffscreenCanvas(width, height);
  // An alpha canvas: the renderer clears to transparent, punches knockouts, and composites the solid ground
  // under everything last. On an alpha:false canvas that ground never shows (the canvas starts opaque black) —
  // S6's decode-back caught exactly that.
  const ctx = canvas.getContext("2d", { alpha: true, willReadFrequently: true })!;
  const range = declared.fullRange ? "full" : "limited";
  let failure: unknown = null;
  let encoderColorSpace: VideoColorSpaceInit | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      let out = meta;
      if (meta?.decoderConfig) {
        encoderColorSpace = meta.decoderConfig.colorSpace ?? null;
        out = { ...meta, decoderConfig: { ...meta.decoderConfig, colorSpace: declared } };
      }
      target.add(chunk, out);
    },
    error: (e) => {
      failure = e;
    },
  });
  encoder.configure(config);
  const total = frameCount(specDuration(spec), fps);
  const started = performance.now();
  try {
    for (const n of renderFrames(ctx, spec)) {
      if (failure) throw failure;
      if (spec.signal?.aborted) throw new ExportCancelled("export cancelled");
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const ts = frameTimestampUs(n, fps);
      const frame = new VideoFrame(rgbaToI420(rgba, width, height, range), {
        format: "I420",
        codedWidth: width,
        codedHeight: height,
        timestamp: ts,
        duration: frameTimestampUs(n + 1, fps) - ts,
        colorSpace: declared,
      });
      encoder.encode(frame, { keyFrame: n % spec.keyframeEvery === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) {
        await new Promise((r) => encoder.addEventListener("dequeue", r, { once: true }));
      }
      spec.onProgress?.(n + 1, total);
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (failure) throw failure;
  return {
    config,
    frames: total,
    durationUs: frameTimestampUs(total, fps),
    encodeMs: Math.round(performance.now() - started),
    encoderColorSpace,
    declared,
  };
}

export async function exportWebm(spec: ExportSpec): Promise<ExportResult> {
  const { width, height, fps } = spec;
  const config = { ...buildEncoderConfig({ ...spec, alpha: false }) };
  const mux = createWebmMuxer({ width, height, fps, alpha: false });
  const r = await encode(spec, config, COLOR.vp9, mux);
  const buffer = mux.finalize();
  // S1 carry-over: the muxer's Segment Duration stops at the last block's timestamp.
  patchSegmentDuration(new Uint8Array(buffer), r.durationUs / 1000);
  return { buffer, ...r };
}

export async function exportMp4(spec: ExportSpec): Promise<ExportResult> {
  const { width, height, fps } = spec;
  const config: VideoEncoderConfig = {
    codec: avcCodecString(width, height, fps),
    width,
    height,
    framerate: fps,
    bitrate: spec.bitrate,
    bitrateMode: "variable",
    latencyMode: "quality",
    avc: { format: "avc" },
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) {
    // Chromium builds without proprietary codecs have no H.264 encoder (this host's does not): say so plainly.
    throw new ExportUnsupported(
      `H.264 (${config.codec}) isn't available in this browser — WebM (VP9) and the PNG sequence are`,
    );
  }
  const mux = createMp4Muxer({ width, height, fps });
  const r = await encode(spec, config, COLOR.avc, mux);
  return { buffer: mux.finalize(), ...r };
}

export function buildEncoderConfig(spec: EncodeSpec): VideoEncoderConfig {
  return {
    codec: vp9CodecString(spec.width, spec.height, spec.fps),
    width: spec.width,
    height: spec.height,
    framerate: spec.fps,
    bitrate: spec.bitrate,
    bitrateMode: "variable",
    latencyMode: "quality",
    alpha: spec.alpha ? "keep" : "discard",
  };
}
