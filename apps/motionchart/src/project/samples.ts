// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// The sample charts a visitor sees first. Real figures from the World Bank's World Development Indicators (CC BY 4.0),
// written by scripts/fetch-samples.mjs; the source line is part of the chart, so every export carries the credit.
// "synthetic" is the made-up fixture the browser tests use; it is reachable by link but not offered as a button.
import { BAR_RACE_FIXTURE, barRaceToCsv } from "../data/barRace";
import gdp from "../data/samples/gdp.csv?raw";
import life from "../data/samples/life-expectancy.csv?raw";
import population from "../data/samples/population.csv?raw";
import { type Project, defaultProject, serializeProject } from "./schema";

const WORLD_BANK = "Adapted from World Bank WDI · CC BY 4.0";

export type SampleId = "gdp" | "population" | "life" | "synthetic";
export const SAMPLE_BUTTONS: readonly [SampleId, string][] = [
  ["gdp", "Economies"],
  ["population", "Population"],
  ["life", "Life expectancy"],
];

function make(
  name: string,
  label: string,
  csv: string,
  title: string,
  subtitle: string,
  f: (p: Project) => void,
): Project {
  const p = defaultProject(csv);
  p.name = name;
  p.data.source.name = `Sample · ${label}`;
  p.text = { title, subtitle, source: WORLD_BANK };
  f(p);
  return p;
}

export function sampleProject(id: SampleId): Project {
  if (id === "gdp")
    return make(
      "largest-economies",
      "economies",
      gdp,
      "The world's largest economies",
      "GDP, current US$ trillions · 1980–2025",
      (p) => {
        p.motion.duration = 30;
      },
    );
  if (id === "population")
    return make(
      "most-populous-countries",
      "population",
      population,
      "The most populous countries",
      "Population, millions · 1960–2025",
      (p) => {
        p.motion.duration = 30;
      },
    );
  if (id === "life")
    return make(
      "life-expectancy",
      "life expectancy",
      life,
      "How long people live",
      "Life expectancy at birth, years · 1960–2024",
      (p) => {
        p.archetype = "line-reveal";
        p.motion.duration = 20;
        p.timeline.holdIn = 1;
        p.timeline.holdOut = 2.5;
      },
    );
  return defaultProject(barRaceToCsv(BAR_RACE_FIXTURE));
}

const IDS: readonly SampleId[] = ["gdp", "population", "life", "synthetic"];

const NAMES = SAMPLE_BUTTONS.map(([id]) => sampleProject(id).name);
export const isSampleName = (name: string) => NAMES.includes(name);

export function isUntouchedSample(p: Project): boolean {
  const s = serializeProject(p);
  return IDS.some((id) => serializeProject(sampleProject(id)) === s);
}

// What to open: a visitor's own saved work always wins over a ?sample= link; an untouched sample gives way to the one asked for.
export function initialProject(
  saved: Project | null,
  search: string,
): { project: Project; keptOwnWork: boolean } {
  const asked = new URLSearchParams(search).get("sample");
  const id = IDS.find((x) => x === asked);
  if (saved && !isUntouchedSample(saved)) return { project: saved, keptOwnWork: !!id };
  if (id) return { project: sampleProject(id), keptOwnWork: false };
  return { project: saved ?? sampleProject("gdp"), keptOwnWork: false };
}
