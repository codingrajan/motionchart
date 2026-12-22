// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// CSV / TSV text → rows (S4). Pasted spreadsheets arrive tab-separated and European exports use
// semicolons, so the delimiter is sniffed from the header line. RFC 4180 quoting: quoted fields may
// hold the delimiter, newlines and "" escapes. Blank rows are dropped; every kept row carries the
// 1-based source line it started on, so errors can say "Row 14".
export interface ParsedCsv {
  rows: string[][];
  lines: number[];
  delimiter: "," | ";" | "\t";
}

function sniff(text: string): ParsedCsv["delimiter"] {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch as keyof typeof counts]++;
  }
  if (counts["\t"] > counts[","] && counts["\t"] >= counts[";"]) return "\t";
  if (counts[";"] > counts[","]) return ";";
  return ",";
}

export function parseCsv(input: string): ParsedCsv {
  const text = input.replace(/^﻿/, "");
  const delimiter = sniff(text);
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endRow = () => {
    row.push(field);
    if (!(row.length === 1 && row[0]!.trim() === "")) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
    field = "";
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
        field += ch;
      }
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else field += ch;
  }
  if (field !== "" || row.length > 0) endRow();
  return { rows, lines, delimiter };
}
