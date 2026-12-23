// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// mp4-muxer wiring (D-019; pinned 5.2.2, roles 6 + 7). H.264 in MP4, fast start (moov before mdat) so an NLE
// or a browser can read it progressively. The colr/nclx box comes from the decoder config's colour space,
// which the encoder loop sets to the matrix and range the frames were converted with (encoder.ts COLOR.avc).
import { ArrayBufferTarget, Muxer } from "mp4-muxer";

export interface Mp4Spec {
  width: number;
  height: number;
  fps: number;
}

// mp4-muxer uses `frameRate` only as the track's timescale, and takes whole numbers only. An NTSC rate is n·1000/1001,
// so its clock is n·1000 ticks a second and every frame is exactly 1001 of them: constant timing, no rounding.
export function timescaleFor(fps: number): number {
  return Number.isInteger(fps) ? fps : Math.round(fps) * 1000;
}

export function createMp4Muxer(spec: Mp4Spec) {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width: spec.width,
      height: spec.height,
      frameRate: timescaleFor(spec.fps),
    },
    fastStart: "in-memory",
  });
  return {
    add: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) =>
      muxer.addVideoChunk(chunk, meta),
    // for tests: raw bytes + an explicit decoder config, no EncodedVideoChunk needed
    addRaw: (
      data: Uint8Array,
      type: "key" | "delta",
      timestampUs: number,
      durationUs: number,
      meta?: EncodedVideoChunkMetadata,
    ) => muxer.addVideoChunkRaw(data, type, timestampUs, durationUs, meta),
    finalize: (): ArrayBuffer => {
      muxer.finalize();
      return target.buffer;
    },
  };
}
