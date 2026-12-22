// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Cell values → numbers and periods (S4). Numbers accept a leading currency sign and either Indian
// (1,23,456) or western (1,234,567) grouping; a percent sign is refused rather than guessed. Periods
// carry a granularity so a column mixing "Jan 2024" and "2024-01-31" can bucket to months.
export type NumberResult = { ok: true; value: number } | { ok: false; reason: string };

const NUM =
  /^([-−]?)\s*(?:[₹$€£]\s*)?([-−]?)(\d{1,3}(?:,\d{2})*(?:,\d{3})|\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/;

export function parseNumber(raw: string): NumberResult {
  const s = raw.trim();
  const m = NUM.exec(s);
  if (!m || (m[1] && m[2])) return { ok: false, reason: "isn't a number" };
  const sign = m[1] || m[2] ? -1 : 1;
  const value = sign * Number(`${m[3]!.replaceAll(",", "")}${m[4] ?? ""}`);
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}

export type Grain = "year" | "quarter" | "month" | "day";
export type DateOrder = "dmy" | "mdy";
export type PeriodResult =
  | { ok: true; grain: Grain; y: number; q?: number; m?: number; d?: number }
  | { ok: false; reason: string };

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const BAD: PeriodResult = { ok: false, reason: "isn't a date" };

function day(y: number, m: number, d: number): PeriodResult {
  if (m < 1 || m > 12 || d < 1) return BAD;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= last ? { ok: true, grain: "day", y, m, d } : BAD;
}

type Match = (m: RegExpExecArray, order: DateOrder) => PeriodResult;

const PATTERNS: readonly (readonly [RegExp, Match])[] = [
  [/^(\d{4})$/, (m) => ({ ok: true, grain: "year", y: +m[1]! })],
  [
    /^(\d{4})-(\d{1,2})$/,
    (m) => (+m[2]! >= 1 && +m[2]! <= 12 ? { ok: true, grain: "month", y: +m[1]!, m: +m[2]! } : BAD),
  ],
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m) => day(+m[1]!, +m[2]!, +m[3]!)],
  [
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/,
    (m, order) => (order === "dmy" ? day(+m[3]!, +m[2]!, +m[1]!) : day(+m[3]!, +m[1]!, +m[2]!)),
  ],
  [
    /^([A-Za-z]{3,9})\.?\s+(\d{4})$/,
    (m) => {
      const word = m[1]!.toLowerCase();
      const k = MONTHS.findIndex(
        (name) => name.startsWith(word) && (word.length === 3 || word === name || word === "sept"),
      );
      return k >= 0 ? { ok: true, grain: "month", y: +m[2]!, m: k + 1 } : BAD;
    },
  ],
  [/^Q([1-4])\s+(\d{4})$/i, (m) => ({ ok: true, grain: "quarter", y: +m[2]!, q: +m[1]! })],
  [/^(\d{4})\s+Q([1-4])$/i, (m) => ({ ok: true, grain: "quarter", y: +m[1]!, q: +m[2]! })],
];

export function parsePeriod(raw: string, order: DateOrder): PeriodResult {
  const s = raw.trim();
  for (const [re, fn] of PATTERNS) {
    const m = re.exec(s);
    if (m) return fn(m, order);
  }
  return BAD;
}

// Slash dates: a first field over 12 proves d/m, a second over 12 proves m/d; neither → d/m, flagged.
export function detectDateOrder(cells: readonly string[]): {
  order: DateOrder;
  ambiguous: boolean;
} {
  let dmy = false;
  let mdy = false;
  let slash = false;
  for (const c of cells) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(c.trim());
    if (!m) continue;
    slash = true;
    if (+m[1]! > 12) dmy = true;
    if (+m[2]! > 12) mdy = true;
  }
  if (mdy && !dmy) return { order: "mdy", ambiguous: false };
  return { order: "dmy", ambiguous: slash && !dmy };
}
