// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// .mchart (04 §2, 05 malicious-file row, S8): versioned JSON, validated by hand — a file is accepted whole or not at all.
import { describe, expect, it } from "vitest";
import {
  MCHART_VERSION,
  type Project,
  defaultProject,
  parseProject,
  serializeProject,
} from "./schema";

const good = (): Project => ({
  ...defaultProject("a,b\n1,2\n"),
  name: "shipments-race",
  removed: ["Series C"],
  registry: { "Series A": "#39DFBE" },
});

describe(".mchart schema", () => {
  it("round-trips: serialize → parse gives back the same project", () => {
    const p = good();
    const r = parseProject(serializeProject(p));
    expect(r).toEqual({ ok: true, project: p });
  });

  it("a file from a newer version is refused whole with the product's message", () => {
    const j = JSON.parse(serializeProject(good()));
    j.version = MCHART_VERSION + 1;
    j.brandKit = { font: "x" }; // a field this version doesn't know — must not matter, the version decides first
    const r = parseProject(JSON.stringify(j));
    expect(r).toEqual({
      ok: false,
      kind: "newer",
      message: `Made with a newer Motionchart (file version ${MCHART_VERSION + 1}; this one reads ${MCHART_VERSION}) — nothing was loaded.`,
    });
  });

  it("a version-1 file (S8) migrates: everything kept, aspect 16:9", () => {
    const j = JSON.parse(serializeProject(good()));
    j.version = 1;
    j.layout = undefined; // dropped by JSON.stringify
    j.archetype = undefined; // a v3 field (S11)
    const r = parseProject(JSON.stringify(j));
    expect(r).toEqual({ ok: true, project: { ...good(), layout: { aspect: "16:9" } } });
  });

  it("a version-1 file carrying a v2 field is damaged, not half-migrated", () => {
    const j = JSON.parse(serializeProject(good()));
    j.version = 1;
    const r = parseProject(JSON.stringify(j));
    expect(r).toMatchObject({ ok: false, kind: "malformed" });
  });

  // S11 (v3): archetype. A v2 file migrates to bar race; line reveal is 16:9 only until S16 (MC-D-019).
  it("a version-2 file (S9) migrates: everything kept, archetype bar race", () => {
    const j = JSON.parse(serializeProject(good()));
    j.version = 2;
    j.archetype = undefined;
    const r = parseProject(JSON.stringify(j));
    expect(r).toEqual({ ok: true, project: { ...good(), archetype: "bar-race" } });
  });

  it("a version-2 file carrying a v3 field is damaged, not half-migrated", () => {
    const j = JSON.parse(serializeProject(good()));
    j.version = 2;
    expect(parseProject(JSON.stringify(j))).toMatchObject({ ok: false, kind: "malformed" });
  });

  it("a line-reveal project round-trips", () => {
    const p: Project = { ...good(), archetype: "line-reveal" };
    expect(parseProject(serializeProject(p))).toEqual({ ok: true, project: p });
  });

  it("a line reveal in 9:16 or 1:1 is refused whole: that contract is not built yet", () => {
    for (const aspect of ["9:16", "1:1"]) {
      const j = JSON.parse(serializeProject({ ...good(), archetype: "line-reveal" }));
      j.layout.aspect = aspect;
      const r = parseProject(JSON.stringify(j));
      expect(r).toMatchObject({ ok: false, kind: "malformed" });
      if (!r.ok) expect(r.message).toContain("line reveal is 16:9 only");
    }
  });

  it("an unknown archetype is refused", () => {
    const j = JSON.parse(serializeProject(good()));
    j.archetype = "kpi-counter";
    expect(parseProject(JSON.stringify(j))).toMatchObject({ ok: false, kind: "malformed" });
  });

  it("not JSON, or not a Motionchart file, is refused", () => {
    expect(parseProject("{nope")).toMatchObject({ ok: false, kind: "not-mchart" });
    expect(parseProject('{"format":"figma","version":1}')).toMatchObject({
      ok: false,
      kind: "not-mchart",
    });
    expect(parseProject("[]")).toMatchObject({ ok: false, kind: "not-mchart" });
  });

  // biome-ignore lint/suspicious/noExplicitAny: the cases rewrite arbitrary parsed JSON
  const cases: [string, (j: Record<string, any>) => void][] = [
    [
      "unknown top-level field",
      (j) => {
        j.extra = 1;
      },
    ],
    [
      "unknown nested field",
      (j) => {
        j.canvas.glow = true;
      },
    ],
    [
      "missing field",
      (j) => {
        j.motion = undefined; // dropped by JSON.stringify
      },
    ],
    [
      "wrong type",
      (j) => {
        j.name = 42;
      },
    ],
    [
      "enum out of set",
      (j) => {
        j.canvas.mode = "light";
      },
    ],
    [
      "fps not in the conform set",
      (j) => {
        j.timeline.fps = "12";
      },
    ],
    [
      "duration out of range",
      (j) => {
        j.motion.duration = 5;
      },
    ],
    [
      "negative hold",
      (j) => {
        j.timeline.holdIn = -1;
      },
    ],
    [
      "NaN smuggled as a string",
      (j) => {
        j.timeline.holdOut = "NaN";
      },
    ],
    [
      "registry colour not #RRGGBB",
      (j) => {
        j.registry["Series A"] = "red; background:url(x)";
      },
    ],
    [
      "removed not a string list",
      (j) => {
        j.removed = [1];
      },
    ],
    [
      "prototype pollution key",
      (j) => {
        j.registry = JSON.parse('{"__proto__":"#000000"}');
      },
    ],
    [
      "csv over the size cap",
      (j) => {
        j.data.csv = "x".repeat(20 * 1024 * 1024 + 1);
      },
    ],
    [
      "version not an integer",
      (j) => {
        j.version = 0.5;
      },
    ],
  ];
  for (const [label, mutate] of cases) {
    it(`malformed (${label}) is refused, never partially applied`, () => {
      const j = JSON.parse(serializeProject(good()));
      mutate(j);
      const r = parseProject(JSON.stringify(j));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.kind).toBe("malformed");
        expect(r.message).toMatch(/^This project file is damaged \(.+\) — nothing was loaded\.$/);
      }
      expect(r).not.toHaveProperty("project");
    });
  }

  it("the default project is the sample, solid dark ground, Broadcast, 60 s at 30 fps, 1.5 s holds, loop on", () => {
    const p = defaultProject("period,A\n2006,1\n");
    expect(p).toMatchObject({
      format: "mchart",
      version: MCHART_VERSION,
      data: { source: { kind: "sample" } },
      canvas: { mode: "solid", variant: "dark", ticker: true, checker: true },
      motion: { preset: "broadcast", duration: 60 },
      timeline: { fps: "30", holdIn: 1.5, holdOut: 1.5, loop: true },
      archetype: "bar-race",
    });
    expect(parseProject(serializeProject(p)).ok).toBe(true);
  });
});
