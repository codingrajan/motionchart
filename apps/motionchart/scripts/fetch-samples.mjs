// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Rebuilds src/data/samples/*.csv from the World Bank's World Development Indicators (CC BY 4.0).
//   node scripts/fetch-samples.mjs
// Refuses a sample if a listed country has a gap, or if a country left off the list belonged in the top six in any year
// (the chart shows six bars, so a missing one would make the title false).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(import.meta.dirname, "../src/data/samples");
const API = "https://api.worldbank.org/v2/country";
const SAMPLES = [
  {
    file: "gdp.csv",
    indicator: "NY.GDP.MKTP.CD",
    years: [1980, 2025],
    scale: 1e12,
    decimals: 2,
    top: 6,
    countries: {
      USA: "United States",
      CHN: "China",
      JPN: "Japan",
      DEU: "Germany",
      GBR: "UK",
      FRA: "France",
      IND: "India",
      ITA: "Italy",
      BRA: "Brazil",
    },
  },
  {
    file: "population.csv",
    indicator: "SP.POP.TOTL",
    years: [1960, 2025],
    scale: 1e6,
    decimals: 1,
    top: 6,
    countries: {
      CHN: "China",
      IND: "India",
      USA: "United States",
      IDN: "Indonesia",
      PAK: "Pakistan",
      NGA: "Nigeria",
      BRA: "Brazil",
      BGD: "Bangladesh",
      RUS: "Russia",
      JPN: "Japan",
    },
  },
  {
    file: "life-expectancy.csv",
    indicator: "SP.DYN.LE00.IN",
    years: [1960, 2024],
    scale: 1,
    decimals: 1,
    countries: {
      JPN: "Japan",
      USA: "United States",
      CHN: "China",
      BRA: "Brazil",
      IND: "India",
      NGA: "Nigeria",
    },
  },
];

const get = async (path) => {
  const r = await fetch(`${API}/${path}`);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
};
const [, all] = await get("all?format=json&per_page=400");
const real = new Set(all.filter((c) => c.region.value !== "Aggregates").map((c) => c.id));
mkdirSync(out, { recursive: true });

for (const s of SAMPLES) {
  const [meta, rows] = await get(
    `all/indicator/${s.indicator}?format=json&date=${s.years.join(":")}&per_page=20000`,
  );
  if (meta.pages !== 1) throw new Error(`${s.file}: ${meta.pages} pages, expected 1`);
  const byYear = new Map();
  for (const r of rows) {
    if (r.value === null || !real.has(r.countryiso3code)) continue;
    if (!byYear.has(r.date)) byYear.set(r.date, new Map());
    byYear.get(r.date).set(r.countryiso3code, r.value);
  }
  const ids = Object.keys(s.countries);
  const lines = [["Year", ...Object.values(s.countries)].join(",")];
  for (let y = s.years[0]; y <= s.years[1]; y++) {
    const v = byYear.get(String(y));
    const gap = ids.filter((id) => !v?.has(id));
    if (gap.length) throw new Error(`${s.file}: ${y} has no value for ${gap.join(", ")}`);
    if (s.top) {
      const top = [...v]
        .sort((a, b) => b[1] - a[1])
        .slice(0, s.top)
        .map(([id]) => id);
      const left = top.filter((id) => !ids.includes(id));
      if (left.length)
        throw new Error(`${s.file}: ${left.join(", ")} was in the top ${s.top} in ${y}`);
    }
    lines.push([y, ...ids.map((id) => (v.get(id) / s.scale).toFixed(s.decimals))].join(","));
  }
  writeFileSync(join(out, s.file), `${lines.join("\n")}\n`);
  console.log(
    `${s.file}: ${ids.length} countries, ${lines.length - 1} years, World Bank update ${meta.lastupdated}`,
  );
}
