// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { mapCsv } from "../data/mapping";
import { SAMPLE_BUTTONS, initialProject, isUntouchedSample, sampleProject } from "./samples";
import { parseProject, serializeProject } from "./schema";

describe("sample charts", () => {
  it.each(SAMPLE_BUTTONS.map(([id]) => id))(
    "%s parses clean, credits its source and saves",
    (id) => {
      const p = sampleProject(id);
      const m = mapCsv(p.data.csv);
      if (!m.ok) throw new Error(m.message);
      expect(m.issues).toEqual([]);
      expect(m.rowsUsed).toBe(m.rowsTotal);
      expect(p.text.source).toMatch(/World Bank.*CC BY 4\.0/);
      // the years in the subtitle are the years in the data
      expect(p.text.subtitle).toContain(`${m.data.periods[0]}–${m.data.periods.at(-1)}`);
      expect(parseProject(serializeProject(p))).toEqual({ ok: true, project: p });
    },
  );
});

describe("what opens first", () => {
  const own = { ...sampleProject("gdp"), name: "my-chart" };
  it("a new visitor gets the economies sample, or the one the link names", () => {
    expect(initialProject(null, "").project.name).toBe("largest-economies");
    expect(initialProject(null, "?sample=life").project.name).toBe("life-expectancy");
    expect(initialProject(null, "?sample=nonsense").project.name).toBe("largest-economies");
  });
  it("a link swaps an untouched sample but never replaces edited work", () => {
    expect(isUntouchedSample(sampleProject("gdp"))).toBe(true);
    expect(isUntouchedSample(own)).toBe(false);
    expect(initialProject(sampleProject("gdp"), "?sample=population")).toEqual({
      project: sampleProject("population"),
      keptOwnWork: false,
    });
    expect(initialProject(own, "?sample=population")).toEqual({ project: own, keptOwnWork: true });
    expect(initialProject(own, "")).toEqual({ project: own, keptOwnWork: false });
  });
});
