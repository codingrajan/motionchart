// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { detectDateOrder, parseNumber, parsePeriod } from "./values";

describe("parseNumber", () => {
  it.each([
    ["₹1,23,456", 123456],
    ["₹ 98,450.50", 98450.5],
    ["₹12,10,000", 1210000],
    ["1,40,900", 140900],
    ["$1,234,567.8", 1234567.8],
    ["€ 12", 12],
    ["-3.5", -3.5],
    ["  42  ", 42],
    ["0", 0],
  ])("%s → %d", (s, v) => {
    expect(parseNumber(s)).toEqual({ ok: true, value: v });
  });
  it.each(["", "abc", "12%", "1,2,3", "₹", "--1", "1.2.3"])("%j is not a number", (s) => {
    expect(parseNumber(s).ok).toBe(false);
  });
});

describe("parsePeriod", () => {
  it("years, months, quarters and days, each with its granularity", () => {
    expect(parsePeriod("2019", "dmy")).toMatchObject({ ok: true, grain: "year", y: 2019 });
    expect(parsePeriod("2024-03", "dmy")).toMatchObject({
      ok: true,
      grain: "month",
      y: 2024,
      m: 3,
    });
    expect(parsePeriod("Jan 2024", "dmy")).toMatchObject({
      ok: true,
      grain: "month",
      y: 2024,
      m: 1,
    });
    expect(parsePeriod("February 2024", "dmy")).toMatchObject({ ok: true, grain: "month", m: 2 });
    expect(parsePeriod("Q3 2024", "dmy")).toMatchObject({
      ok: true,
      grain: "quarter",
      y: 2024,
      q: 3,
    });
    expect(parsePeriod("2024 Q1", "dmy")).toMatchObject({ ok: true, grain: "quarter", q: 1 });
    expect(parsePeriod("2024-01-31", "dmy")).toMatchObject({
      ok: true,
      grain: "day",
      y: 2024,
      m: 1,
      d: 31,
    });
    expect(parsePeriod("31/01/2024", "dmy")).toMatchObject({ ok: true, grain: "day", m: 1, d: 31 });
    expect(parsePeriod("01/31/2024", "mdy")).toMatchObject({ ok: true, grain: "day", m: 1, d: 31 });
  });
  it("rejects impossible dates with the 02-ux voice", () => {
    expect(parsePeriod("13/45/2026", "dmy")).toEqual({ ok: false, reason: "isn't a date" });
    expect(parsePeriod("2023-02-29", "dmy")).toEqual({ ok: false, reason: "isn't a date" });
    expect(parsePeriod("hello", "dmy")).toEqual({ ok: false, reason: "isn't a date" });
  });
});

describe("detectDateOrder", () => {
  it("a first field over 12 proves day/month; a second field over 12 proves month/day", () => {
    expect(detectDateOrder(["31/01/2024", "01/02/2024"])).toEqual({
      order: "dmy",
      ambiguous: false,
    });
    expect(detectDateOrder(["01/31/2024", "02/01/2024"])).toEqual({
      order: "mdy",
      ambiguous: false,
    });
  });
  it("an undecidable column reads day/month and says it is ambiguous", () => {
    expect(detectDateOrder(["01/02/2024", "03/04/2024"])).toEqual({
      order: "dmy",
      ambiguous: true,
    });
    expect(detectDateOrder(["2024-01-01", "Jan 2024"])).toEqual({ order: "dmy", ambiguous: false });
  });
});
