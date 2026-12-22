// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Column-role mapper (S4, 02-ux Z1): infer time / series / value roles, long or wide shape, and
// build BarRaceData with every row-level problem surfaced in the product's voice. Decisions: MC-D-007.
import type { BarRaceData } from "./barRace";
import { type ParsedCsv, parseCsv } from "./csv";
import { type Grain, detectDateOrder, parseNumber, parsePeriod } from "./values";

export type Roles =
  | { shape: "long"; time: number; series: number; value: number }
  | { shape: "wide"; time: number; values: number[] };

export interface Issue {
  line?: number;
  kind: "skipped" | "gap" | "ambiguous" | "merged";
  message: string;
}

export interface Mapped {
  ok: true;
  roles: Roles;
  data: BarRaceData;
  issues: Issue[];
  rowsUsed: number;
  rowsTotal: number;
  note: string;
}

const MAJORITY = 0.5;
const GRAINS: Grain[] = ["year", "quarter", "month", "day"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function column(t: ParsedCsv, c: number): string[] {
  return t.rows.slice(1).map((r) => (r[c] ?? "").trim());
}

function rate(cells: string[], ok: (s: string) => boolean): number {
  const filled = cells.filter((s) => s !== "");
  return filled.length ? filled.filter(ok).length / filled.length : 0;
}

export function inferRoles(
  t: ParsedCsv,
): { ok: true; roles: Roles } | { ok: false; message: string } {
  const width = t.rows[0]?.length ?? 0;
  const cols = Array.from({ length: width }, (_, c) => column(t, c));
  const time = cols.findIndex((cells) => {
    const { order } = detectDateOrder(cells);
    return rate(cells, (s) => parsePeriod(s, order).ok) > MAJORITY;
  });
  if (time < 0) return { ok: false, message: "needs a time column" };
  const numeric = cols.flatMap((cells, c) =>
    c !== time && rate(cells, (s) => parseNumber(s).ok) > MAJORITY ? [c] : [],
  );
  if (numeric.length === 0) return { ok: false, message: "needs a value column" };
  const series = cols.findIndex((cells, c) => {
    if (c === time || numeric.includes(c)) return false;
    const filled = cells.filter((s) => s !== "");
    return filled.length > 0 && new Set(filled).size < filled.length;
  });
  if (series >= 0) return { ok: true, roles: { shape: "long", time, series, value: numeric[0]! } };
  return { ok: true, roles: { shape: "wide", time, values: numeric } };
}

interface Bucket {
  key: number;
  label: string;
}

function bucket(p: { y: number; q?: number; m?: number; d?: number }, grain: Grain): Bucket {
  const m = p.m ?? (p.q ? (p.q - 1) * 3 + 1 : 1);
  switch (grain) {
    case "year":
      return { key: p.y, label: String(p.y) };
    case "quarter": {
      const q = p.q ?? Math.ceil(m / 3);
      return { key: p.y * 4 + q - 1, label: `Q${q} ${p.y}` };
    }
    case "month":
      return { key: p.y * 12 + m - 1, label: `${MON[m - 1]} ${p.y}` };
    case "day":
      return {
        key: Date.UTC(p.y, m - 1, p.d ?? 1) / 86_400_000,
        label: `${p.d} ${MON[m - 1]} ${p.y}`,
      };
  }
}

export function toBarRace(t: ParsedCsv, roles: Roles): Omit<Mapped, "ok" | "roles"> {
  const issues: Issue[] = [];
  const header = t.rows[0]!;
  const body = t.rows.slice(1);
  const lines = t.lines.slice(1);
  const timeCells = column(t, roles.time);
  const { order, ambiguous } = detectDateOrder(timeCells);
  const parsed = timeCells.map((s) => parsePeriod(s, order));
  const grains = parsed.flatMap((p) => (p.ok ? [GRAINS.indexOf(p.grain)] : []));
  const grain = GRAINS[Math.min(...grains)]!;
  if (ambiguous) {
    const example = timeCells.find((s) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(s))!;
    const p = parsePeriod(example, "dmy");
    const read = p.ok ? `${p.d} ${MON[p.m! - 1]} ${p.y}` : example;
    issues.push({
      kind: "ambiguous",
      message: `Dates like ${example} are read as day/month (${read}) — switch to month/day if that's wrong`,
    });
  }

  // cells[(series)][periodKey] = value | null (gap), with the source line that set it
  const names: string[] = [];
  const periods = new Map<number, string>();
  const cells = new Map<string, Map<number, { v: number | null; line: number }>>();
  let used = 0;
  const put = (name: string, b: Bucket, v: number | null, line: number) => {
    if (!cells.has(name)) {
      cells.set(name, new Map());
      names.push(name);
    }
    periods.set(b.key, b.label);
    const prev = cells.get(name)!.get(b.key);
    if (prev) {
      issues.push({
        line,
        kind: "merged",
        message: `Row ${line}: ${name}, ${b.label} already has a value (row ${prev.line}) — the later row is used`,
      });
    }
    cells.get(name)!.set(b.key, { v, line });
  };

  body.forEach((row, i) => {
    const line = lines[i]!;
    const p = parsed[i]!;
    if (!p.ok) {
      issues.push({
        line,
        kind: "skipped",
        message: `Row ${line}: '${timeCells[i]}' isn't a date — skipped`,
      });
      return;
    }
    const b = bucket(p, grain);
    const pairs: [string, string][] =
      roles.shape === "long"
        ? [[(row[roles.series] ?? "").trim(), (row[roles.value] ?? "").trim()]]
        : roles.values.map((c) => [header[c]!.trim(), (row[c] ?? "").trim()]);
    let usedRow = false;
    for (const [name, raw] of pairs) {
      if (name === "") {
        issues.push({ line, kind: "skipped", message: `Row ${line}: no series name — skipped` });
        continue;
      }
      if (raw === "") {
        put(name, b, null, line);
        usedRow = true;
        continue;
      }
      const n = parseNumber(raw);
      if (!n.ok) {
        issues.push({
          line,
          kind: "skipped",
          message: `Row ${line}: '${raw}' isn't a number — skipped`,
        });
        continue;
      }
      put(name, b, n.value, line);
      usedRow = true;
    }
    if (usedRow) used++;
  });

  const keys = [...periods.keys()].sort((a, b) => a - b);
  const series = names.flatMap((name) => {
    const byKey = cells.get(name)!;
    const known = keys.map((k) => byKey.get(k)?.v ?? null);
    if (known.every((v) => v === null)) {
      issues.push({ kind: "skipped", message: `${name} has no values — left out` });
      return [];
    }
    keys.forEach((k, j) => {
      if (known[j] === null) {
        const at = byKey.get(k);
        const where = at ? `Row ${at.line}: ` : "";
        issues.push({
          line: at?.line,
          kind: "gap",
          message: `${where}${name}, ${periods.get(k)} has no value — drawn as a gap, held from its neighbours`,
        });
      }
    });
    return [{ name, values: fillGaps(known) }];
  });

  const title = roles.shape === "long" ? header[roles.value]!.trim() : "";
  const total = body.length;
  return {
    data: { title, periods: keys.map((k) => periods.get(k)!), series },
    issues,
    rowsUsed: used,
    rowsTotal: total,
    note: used < total ? `${used} of ${total} rows` : "",
  };
}

// Linear between known neighbours; held flat past the first/last known value. Never zero-filled.
function fillGaps(vals: (number | null)[]): number[] {
  const idx = vals.flatMap((v, i) => (v === null ? [] : [i]));
  return vals.map((v, i) => {
    if (v !== null) return v;
    const before = idx.filter((j) => j < i).at(-1);
    const after = idx.find((j) => j > i);
    if (before === undefined) return vals[after!]!;
    if (after === undefined) return vals[before]!;
    const a = vals[before]!;
    const b = vals[after]!;
    return a + ((b - a) * (i - before)) / (after - before);
  });
}

export function mapCsv(text: string): Mapped | { ok: false; message: string } {
  const t = parseCsv(text);
  const r = inferRoles(t);
  if (!r.ok) return r;
  return { ok: true, roles: r.roles, ...toBarRace(t, r.roles) };
}
