// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "./barRace";
import { parseCsv } from "./csv";
import { inferRoles, mapCsv, toBarRace } from "./mapping";

const fixture = (f: string) =>
  readFileSync(resolve(__dirname, "../../../../fixtures/motionchart", f), "utf8");

describe("messy.csv end to end (fixtures/motionchart/README.md's expected result)", () => {
  const r = mapCsv(fixture("messy.csv"));
  if (!r.ok) throw new Error(r.message);
  it("infers a long table: Month = time, Region = series, Revenue = value; Note unmapped", () => {
    expect(r.roles).toEqual({ shape: "long", time: 0, series: 1, value: 2 });
  });
  it("4 series × 3 months, series in first-seen order, 'Delhi, NCR' intact, 'Pune ' trimmed", () => {
    expect(r.data.periods).toEqual(["Jan 2024", "Feb 2024", "Mar 2024"]);
    expect(r.data.series.map((s) => s.name)).toEqual(["Mumbai", "Pune", "Delhi, NCR", "Bengaluru"]);
  });
  it("₹ and Indian grouping parse to plain numbers; the unsymbolled value too", () => {
    const v = Object.fromEntries(r.data.series.map((s) => [s.name, s.values]));
    expect(v.Mumbai).toEqual([123456, 131020, 140900]);
    expect(v.Pune).toEqual([98450.5, 102300, 109875.25]);
    expect(v["Delhi, NCR"]).toEqual([204500, 1210000, 221600]);
  });
  it("Bengaluru's missing January is a surfaced gap held from its neighbour, never a zero", () => {
    const b = r.data.series.find((s) => s.name === "Bengaluru")!;
    expect(b.values).toEqual([188750, 188750, 197400]);
    expect(r.issues).toContainEqual({
      line: 5,
      kind: "gap",
      message: "Row 5: Bengaluru, Jan 2024 has no value — drawn as a gap, held from its neighbours",
    });
  });
  it("12 of 12 data rows used; no skipped rows", () => {
    expect([r.rowsUsed, r.rowsTotal]).toEqual([12, 12]);
    expect(r.issues.filter((i) => i.kind === "skipped")).toEqual([]);
  });
});

describe("wide tables", () => {
  it("bar-race.csv maps back to BAR_RACE_FIXTURE's periods and values", () => {
    const r = mapCsv(fixture("bar-race.csv"));
    if (!r.ok) throw new Error(r.message);
    expect(r.roles.shape).toBe("wide");
    expect(r.data.periods).toEqual(BAR_RACE_FIXTURE.periods);
    expect(r.data.series.map((s) => s.values)).toEqual(
      BAR_RACE_FIXTURE.series.map((s) => s.values),
    );
    expect(r.data.series.map((s) => s.name)).toEqual(BAR_RACE_FIXTURE.series.map((s) => s.name));
  });
});

describe("parse-error surfaces (02-ux Z1 voice)", () => {
  it("a bad date is skipped by row number and the count note says so", () => {
    const r = mapCsv("date,a,b\n2024-01,1,2\n13/45/2026,3,4\n2024-02,5,6\n");
    if (!r.ok) throw new Error(r.message);
    expect(r.issues).toContainEqual({
      line: 3,
      kind: "skipped",
      message: "Row 3: '13/45/2026' isn't a date — skipped",
    });
    expect(r.note).toBe("2 of 3 rows");
  });
  it("a bad number is skipped by row number", () => {
    const r = mapCsv("year,team,score\n2020,a,1\n2020,b,x\n2021,a,2\n2021,b,3\n");
    if (!r.ok) throw new Error(r.message);
    expect(r.issues).toContainEqual({
      line: 3,
      kind: "skipped",
      message: "Row 3: 'x' isn't a number — skipped",
    });
  });
  it("ambiguous slash dates are read day/month and the choice is stated", () => {
    const r = mapCsv("d,a,b\n01/02/2024,1,2\n01/03/2024,3,4\n");
    if (!r.ok) throw new Error(r.message);
    expect(r.data.periods).toEqual(["1 Feb 2024", "1 Mar 2024"]);
    expect(r.issues.some((i) => i.kind === "ambiguous" && /day\/month/.test(i.message))).toBe(true);
  });
  it("two values in one period: the later row wins, and that is surfaced", () => {
    const r = mapCsv(
      "month,team,v\nJan 2024,a,1\n2024-01-15,a,5\nFeb 2024,a,2\nJan 2024,b,1\nFeb 2024,b,3\n",
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.data.series[0]!.values).toEqual([5, 2]);
    expect(r.issues.some((i) => i.kind === "merged" && i.line === 3)).toBe(true);
  });
});

describe("archetype mismatch", () => {
  it("no time column → 'needs a time column', not a broken chart", () => {
    expect(mapCsv("team,score\na,1\nb,2\n")).toEqual({ ok: false, message: "needs a time column" });
  });
  it("no numeric column → 'needs a value column'", () => {
    expect(mapCsv("year,team\n2020,a\n2021,b\n")).toEqual({
      ok: false,
      message: "needs a value column",
    });
  });
  it("inferRoles and toBarRace compose to mapCsv", () => {
    const t = parseCsv("year,a,b\n2020,1,2\n2021,3,4\n");
    const roles = inferRoles(t);
    if (!roles.ok) throw new Error(roles.message);
    expect(toBarRace(t, roles.roles).data.series).toHaveLength(2);
  });
});
