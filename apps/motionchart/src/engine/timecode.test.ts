// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import {
  FPS_SET,
  frameAt,
  holdWidth,
  positionOf,
  rulerTicks,
  timecode,
  wrapLoop,
} from "./timecode";

const opt = (id: string) => FPS_SET.find((o) => o.id === id)!;

describe("the conform set (D-025)", () => {
  it("is 23.976, 24, 25, 29.97 DF, 30, 50, 60 — in that order, with exact rational rates", () => {
    expect(FPS_SET.map((o) => o.label)).toEqual([
      "23.976",
      "24",
      "25",
      "29.97 DF",
      "30",
      "50",
      "60",
    ]);
    expect(opt("23.976").fps).toBe(24000 / 1001);
    expect(opt("29.97df").fps).toBe(30000 / 1001);
  });
});

describe("timecode labels", () => {
  it("non-drop counts at the base rate; 23.976 labels at 24", () => {
    expect(timecode(0, opt("30"))).toBe("00:00:00:00");
    expect(timecode(348, opt("23.976"))).toBe("00:00:14:12"); // the mockup's frame 348
    expect(timecode(1438, opt("23.976"))).toBe("00:00:59:22");
    expect(timecode(90_000, opt("25"))).toBe("01:00:00:00");
  });
  it("29.97 drop-frame: semicolon, and ;00/;01 skipped each minute except every tenth", () => {
    const df = opt("29.97df");
    expect(timecode(1797, df)).toBe("00:00:59;27"); // last frame of 60 s — the mockup's FPS menu
    expect(timecode(1799, df)).toBe("00:00:59;29");
    expect(timecode(1800, df)).toBe("00:01:00;02");
    expect(timecode(17_982, df)).toBe("00:10:00;00");
    expect(timecode(107_892, df)).toBe("01:00:00;00"); // one hour of DF = 107,892 frames
  });
  it("drop-frame labels are unique, strictly increasing, and skip exactly 18 per 10 minutes", () => {
    const df = opt("29.97df");
    const toCount = (tc: string) => {
      const [h, m, s, f] = tc.split(/[:;]/).map(Number) as [number, number, number, number];
      return ((h * 60 + m) * 60 + s) * 30 + f;
    };
    let prev = -1;
    let skipped = 0;
    for (let n = 0; n < 17_982; n++) {
      const c = toCount(timecode(n, df));
      expect(c).toBeGreaterThan(prev);
      skipped += c - prev - 1;
      prev = c;
    }
    expect(skipped).toBe(18);
  });
});

describe("track geometry — playhead, fill and holds from one module", () => {
  it("frame n of N sits at n / (N − 1) of the track (the mockup: 348 / 1438 = 24.20%)", () => {
    expect(positionOf(348, 1439)).toBeCloseTo(0.242, 4);
    expect(positionOf(0, 1439)).toBe(0);
    expect(positionOf(1438, 1439)).toBe(1);
  });
  it("frameAt inverts positionOf for every frame", () => {
    for (let n = 0; n < 1439; n++) expect(frameAt(positionOf(n, 1439), 1439)).toBe(n);
  });
  it("a hold of k frames is k / (N − 1) wide (12f → 0.834%, 24f → 1.669%)", () => {
    expect(holdWidth(12, 1439)).toBeCloseTo(0.00834, 5);
    expect(holdWidth(24, 1439)).toBeCloseTo(0.01669, 5);
  });
});

describe("ruler ticks", () => {
  it("60 s picks 15 s majors and 5 s minors, labelled by timecode, at their frame positions", () => {
    const t = rulerTicks(1439, opt("23.976"));
    expect(t.filter((k) => k.major).map((k) => k.label)).toEqual([
      "00:00:00:00",
      "00:00:15:00",
      "00:00:30:00",
      "00:00:45:00",
    ]);
    expect(t.filter((k) => !k.major)).toHaveLength(8);
    for (const k of t) expect(k.position).toBeCloseTo(k.frame / 1438, 9);
  });
  it("drop-frame ruler: a skipped minute-start label maps to the first real frame (;02)", () => {
    const t = rulerTicks(17_982 * 2, FPS_SET.find((o) => o.id === "29.97df")!);
    const labels = t.filter((k) => k.major).map((k) => k.label);
    expect(labels).toContain("00:05:00;02");
    expect(labels).toContain("00:10:00;00");
    for (const k of t.filter((k) => k.major)) expect(timecode(k.frame, FPS_SET[3]!)).toBe(k.label);
  });
  it("a 10 s clip picks 2 s majors", () => {
    const t = rulerTicks(300, opt("30"));
    expect(t.filter((k) => k.major).map((k) => k.frame)).toEqual([0, 60, 120, 180, 240]);
  });
});

describe("loop", () => {
  it("playback past the out point wraps to the in point; off, it stops at the end", () => {
    expect(wrapLoop(1500, { in: 100, out: 1400 }, 1439, true)).toBe(100 + ((1500 - 100) % 1301));
    expect(wrapLoop(1500, { in: 100, out: 1400 }, 1439, false)).toBe(1438);
    expect(wrapLoop(500, { in: 100, out: 1400 }, 1439, true)).toBe(500);
  });
});
