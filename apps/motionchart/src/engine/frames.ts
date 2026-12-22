// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Frame math shared by preview, export and (later) the timeline UI. D-018: frame n is t = n / fps.

function assertFps(fps: number): void {
  if (!(fps > 0) || !Number.isFinite(fps)) throw new RangeError(`fps must be > 0, got ${fps}`);
}

export function frameCount(durationS: number, fps: number): number {
  assertFps(fps);
  return Math.round(durationS * fps);
}

export function frameTime(n: number, fps: number): number {
  assertFps(fps);
  return n / fps;
}

export function frameTimestampUs(n: number, fps: number): number {
  assertFps(fps);
  return Math.round((n * 1_000_000) / fps);
}
