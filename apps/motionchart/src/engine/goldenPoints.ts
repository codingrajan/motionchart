// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Golden-frame sampling (04 §3): fixture × {t₀, t_mid, t_end} × {23.976, 30}. Shared by the Node
// draw-stream suite and the Chromium pixel suite so both check the same frames.
import { frameCount } from "./frames";

export const GOLDEN_FPS: readonly number[] = [24000 / 1001, 30];

export type GoldenPoint = "t0" | "mid" | "end";

export function goldenPoints(durationS: number, fps: number): Record<GoldenPoint, number> {
  const total = frameCount(durationS, fps);
  return { t0: 0, mid: Math.floor(total / 2), end: total - 1 };
}
