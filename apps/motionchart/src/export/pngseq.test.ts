// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { ExportCancelled } from "./encoder";
import { ExportRefused, frameName, inMemoryCeiling, writePngSequence } from "./pngseq";
import { ZipLimitError } from "./zip";

describe("frame names (PRD Round-2: project_0001.png; role 10: user-set start number)", () => {
  it("pads to four digits from the start number", () => {
    expect(frameName("project", 0, 1, 1800)).toBe("project_0001.png");
    expect(frameName("project", 1799, 1, 1800)).toBe("project_1800.png");
    expect(frameName("bar race", 0, 86400, 10)).toBe("bar race_86400.png");
  });
  it("widens the padding when the last number needs it, so names sort", () => {
    expect(frameName("p", 0, 1, 10_000)).toBe("p_00001.png");
  });
});

describe("in-memory ceiling (MC-D-002: measured, 240 MB per reported GB, capped at 8 GB)", () => {
  it.each([
    [8, 1920],
    [16, 1920],
    [4, 960],
    [undefined, 960],
  ])("deviceMemory %s → %d MB", (gb, mb) => {
    expect(inMemoryCeiling(gb)).toBe(mb * 1024 * 1024);
  });
});

// A fake frame renderer: n → bytes of a fixed size, counting calls.
function fakeFrames(size: number) {
  const calls: number[] = [];
  return {
    calls,
    render: async (n: number) => {
      calls.push(n);
      return new Uint8Array(size).fill(n & 255);
    },
  };
}
function fakeFolder() {
  const files = new Map<string, number[]>();
  const removed: string[] = [];
  let aborted = false;
  return {
    files,
    removed,
    get aborted() {
      return aborted;
    },
    dir: {
      getFileHandle: async (name: string) => ({
        createWritable: async () => {
          const buf: number[] = [];
          files.set(name, buf);
          return {
            write: async (c: Uint8Array) => {
              buf.push(...c.subarray(0, 1)); // enough to know bytes arrived
            },
            close: async () => {},
            abort: async () => {
              aborted = true;
            },
          };
        },
      }),
      removeEntry: async (name: string) => {
        removed.push(name);
        files.delete(name);
      },
    },
  };
}

describe("writePngSequence", () => {
  it("refuses in memory above the ceiling before rendering a single export frame", async () => {
    const f = fakeFrames(1_000_000);
    await expect(
      writePngSequence(
        { frames: 1800, name: "project", startNumber: 1, ceiling: 1_000_000_000, render: f.render },
        { kind: "memory" },
      ),
    ).rejects.toThrow(ExportRefused);
    expect(f.calls.length).toBeLessThanOrEqual(5); // only the size samples
  });
  it("the refusal states frames × sampled size and the ceiling, in MB", async () => {
    const f = fakeFrames(1_000_000);
    await expect(
      writePngSequence(
        { frames: 1800, name: "project", startNumber: 1, ceiling: 1_000_000_000, render: f.render },
        { kind: "memory" },
      ),
    ).rejects.toThrow(/1800 frames × ~977 KB ≈ 1,717 MB — over the in-memory ceiling of 954 MB/);
  });
  it("a ZIP32 overflow is refused before frame 0 on any target", async () => {
    const f = fakeFrames(3_000_000);
    const folder = fakeFolder();
    await expect(
      writePngSequence(
        { frames: 1800, name: "p", startNumber: 1, ceiling: 1e12, render: f.render },
        { kind: "folder", dir: folder.dir as never, filename: "p.zip" },
      ),
    ).rejects.toThrow(ZipLimitError);
    expect(folder.files.size).toBe(0);
  });
  it("at the ceiling it runs; one byte-per-frame over it is refused (ceiling + 1)", async () => {
    const ok = fakeFrames(100);
    const r = await writePngSequence(
      {
        frames: 10,
        name: "p",
        startNumber: 1,
        ceiling: 10 * (100 + 30 + 10 + 46 + 10) + 22,
        render: ok.render,
      },
      { kind: "memory" },
    );
    expect(r.frames).toBe(10);
    await expect(
      writePngSequence(
        {
          frames: 10,
          name: "p",
          startNumber: 1,
          ceiling: 10 * (100 + 30 + 10 + 46 + 10) + 21,
          render: fakeFrames(100).render,
        },
        { kind: "memory" },
      ),
    ).rejects.toThrow(ExportRefused);
  });
  it("cancel mid-way aborts the stream and removes the file: no half-written archive", async () => {
    const ctrl = new AbortController();
    const folder = fakeFolder();
    const f = fakeFrames(100);
    const render = async (n: number) => {
      if (n === 12) ctrl.abort();
      return f.render(n);
    };
    await expect(
      writePngSequence(
        { frames: 40, name: "p", startNumber: 1, ceiling: 1e12, render, signal: ctrl.signal },
        { kind: "folder", dir: folder.dir as never, filename: "p.zip" },
      ),
    ).rejects.toThrow(ExportCancelled);
    expect(folder.aborted).toBe(true);
    expect(folder.removed).toEqual(["p.zip"]);
  });
});
