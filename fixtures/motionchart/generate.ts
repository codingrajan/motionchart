// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Regenerates fixtures/motionchart/bar-race.csv from the S1 fixture. messy.csv is hand-written
// and is not generated. Run from the repo root:
//   node --experimental-strip-types fixtures/motionchart/generate.ts
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BAR_RACE_FIXTURE, barRaceToCsv } from "../../apps/motionchart/src/data/barRace.ts";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "bar-race.csv");
writeFileSync(out, barRaceToCsv(BAR_RACE_FIXTURE));
console.log(`wrote ${out}`);
