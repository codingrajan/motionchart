// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import type { BarRaceData } from "./barRace";
import { pinColors, recordColors } from "./registry";

const data = (names: string[]): BarRaceData => ({
  title: "synthetic",
  periods: ["2020", "2021"],
  series: names.map((name) => ({ name, values: [1, 2] })),
});

describe("series registry (name-bound colours, 04 §2)", () => {
  it("a registered name gets its colour back; a new name stays free for the palette", () => {
    const out = pinColors(data(["a", "b"]), { a: "#111111" });
    expect(out.series.map((s) => s.color)).toEqual(["#111111", undefined]);
  });
  it("recording keeps survivors, adds newcomers, and keeps removed names so re-adding restores them", () => {
    let reg = recordColors({}, ["a", "b"], ["#111111", "#222222"]);
    reg = recordColors(reg, ["a", "c"], ["#111111", "#333333"]);
    expect(reg).toEqual({ a: "#111111", b: "#222222", c: "#333333" });
    expect(pinColors(data(["b"]), reg).series[0]!.color).toBe("#222222");
  });
  it("a user colour set in the data always wins over the registry", () => {
    const d = data(["a"]);
    d.series[0]!.color = "#ABCDEF";
    expect(pinColors(d, { a: "#111111" }).series[0]!.color).toBe("#ABCDEF");
  });
  it("names are matched exactly after trimming (a re-paste with 'Pune ' is still Pune)", () => {
    expect(pinColors(data(["Pune "]), { Pune: "#444444" }).series[0]!.color).toBe("#444444");
  });
});
