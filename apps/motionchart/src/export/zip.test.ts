// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ZipLimitError, ZipWriter, crc32, memorySink, planZip } from "./zip";

const enc = new TextEncoder();

describe("crc32", () => {
  it("matches zlib's CRC-32 (reference values from Python zlib.crc32)", () => {
    expect(crc32(enc.encode(""))).toBe(0);
    expect(crc32(enc.encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(enc.encode("motionchart"))).toBe(
      Number(
        execFileSync("python3", ["-c", "import zlib;print(zlib.crc32(b'motionchart'))"])
          .toString()
          .trim(),
      ),
    );
  });
});

describe("ZipWriter (STORE)", () => {
  async function build(files: [string, Uint8Array][]) {
    const sink = memorySink();
    const z = new ZipWriter(sink);
    for (const [n, d] of files) await z.add(n, d);
    await z.finish();
    return sink.bytes();
  }
  it("writes an archive an independent reader accepts, byte for byte", async () => {
    const files: [string, Uint8Array][] = [
      ["project_0001.png", enc.encode("frame one")],
      ["project_0002.png", new Uint8Array(70_000).map((_, i) => i * 31)],
      ["project_0003.png", new Uint8Array(0)],
    ];
    const bytes = await build(files);
    const dir = mkdtempSync(join(tmpdir(), "mczip-"));
    const f = join(dir, "t.zip");
    writeFileSync(f, bytes);
    const py = execFileSync("python3", [
      "-c",
      "import sys,zipfile,hashlib;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());[print(i.filename,i.compress_type,i.file_size,hashlib.sha256(z.read(i)).hexdigest()) for i in z.infolist()]",
      f,
    ])
      .toString()
      .trim()
      .split("\n");
    expect(py[0]).toBe("None"); // testzip: no bad CRC
    expect(execFileSync("unzip", ["-t", f]).toString()).toMatch(/No errors detected/);
    const sha = (d: Uint8Array) =>
      execFileSync(
        "python3",
        ["-c", "import sys,hashlib;print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())"],
        { input: d },
      )
        .toString()
        .trim();
    expect(py.slice(1)).toEqual(files.map(([n, d]) => `${n} 0 ${d.length} ${sha(d)}`));
  });
  it("is deterministic: same files, same bytes (fixed DOS timestamp)", async () => {
    const a = await build([["a.png", enc.encode("x")]]);
    const b = await build([["a.png", enc.encode("x")]]);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
});

describe("planZip refuses ZIP32 overflows before frame 0 (roles 6 + 7)", () => {
  it("65,535 entries fit; 65,536 do not", () => {
    expect(() => planZip(65_535, 1000, 16)).not.toThrow();
    expect(() => planZip(65_536, 1000, 16)).toThrow(ZipLimitError);
  });
  it("an archive whose offsets would pass 4 GiB is refused", () => {
    expect(() => planZip(1800, 2_400_000, 16)).toThrow(ZipLimitError);
    expect(planZip(1800, 1_000_000, 16)).toBeGreaterThan(1800 * 1_000_000);
  });
});
