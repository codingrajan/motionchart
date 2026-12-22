// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Test double for the 2D context: records every draw call and state write as one text line, so a
// frame's rendering reduces to a hashable string with no pixels and no host fonts involved.
export interface RecordingCtx {
  ctx: CanvasRenderingContext2D;
  log: string[];
}

export function recordingCtx(): RecordingCtx {
  const log: string[] = [];
  const target: Record<string, unknown> = {};
  let fontPx = 10;
  let spacing = 0;
  const ctx = new Proxy(target, {
    get(_t, prop) {
      if (typeof prop !== "string") return undefined;
      // Deterministic stand-in metrics: 0.55 em per character at the current font size, plus letterSpacing per
      // character — Chromium's measureText includes letterSpacing (measured, S9).
      if (prop === "measureText") {
        return (text: string) => {
          log.push(`measureText(${text})`);
          return { width: [...text].length * (fontPx * 0.55 + spacing) };
        };
      }
      return (...args: unknown[]) => {
        log.push(`${prop}(${args.map(String).join(",")})`);
      };
    },
    set(_t, prop, value) {
      if (prop === "font") fontPx = Number(/(\d+(?:\.\d+)?)px/.exec(String(value))?.[1] ?? fontPx);
      if (prop === "letterSpacing") spacing = Number.parseFloat(String(value)) || 0;
      log.push(`${String(prop)}=${String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, log };
}
