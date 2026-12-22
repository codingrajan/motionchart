// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// webm-muxer wiring (D-019). The muxer declares AlphaMode when alpha is set; whether the alpha
// plane actually reaches the file depends on the encoder (see docs/motionchart/evidence/m1/).
import { ArrayBufferTarget, Muxer } from "webm-muxer";

export interface MuxSpec {
  width: number;
  height: number;
  fps: number;
  alpha: boolean;
}

export function muxerVideoOptions(spec: MuxSpec) {
  return {
    codec: "V_VP9",
    width: spec.width,
    height: spec.height,
    frameRate: spec.fps,
    alpha: spec.alpha,
  };
}

export function createWebmMuxer(spec: MuxSpec) {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: muxerVideoOptions(spec) });
  return {
    add: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) =>
      muxer.addVideoChunk(chunk, meta),
    finalize: (): ArrayBuffer => {
      muxer.finalize();
      return target.buffer;
    },
  };
}
