// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("strips a BOM and handles CRLF, LF and CR", () => {
    expect(parseCsv("﻿a,b\r\n1,2\n3,4\r5,6").rows).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
  });
  it("keeps commas and escaped quotes inside quoted fields", () => {
    expect(parseCsv('r,"Delhi, NCR","say ""hi"""\n').rows).toEqual([
      ["r", "Delhi, NCR", 'say "hi"'],
    ]);
  });
  it("sniffs tab (a spreadsheet paste) and semicolon delimiters from the header", () => {
    expect(parseCsv("a\tb\n1,5\t2").rows).toEqual([
      ["a", "b"],
      ["1,5", "2"],
    ]);
    expect(parseCsv("a;b\n1,5;2").rows).toEqual([
      ["a", "b"],
      ["1,5", "2"],
    ]);
  });
  it("skips blank rows but keeps each row's source line number (1-based, header = 1)", () => {
    const p = parseCsv("h\n\nx\n  \ny\n");
    expect(p.rows).toEqual([["h"], ["x"], ["y"]]);
    expect(p.lines).toEqual([1, 3, 5]);
  });
  it("counts a quoted newline as part of its field, not a new row", () => {
    const p = parseCsv('a,b\n"two\nlines",2\nz,3');
    expect(p.rows[1]).toEqual(["two\nlines", "2"]);
    expect(p.lines).toEqual([1, 2, 4]);
  });
});
