// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S6: the PNG-sequence ZIP in Chromium — to memory and streamed to a folder (OPFS: the same
// FileSystemDirectoryHandle API a user-granted folder gives), validated by an independent reader; cancel
// leaves no file behind.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

test.setTimeout(180_000);

// Python: testzip, names, and per entry the PNG colour type and count of fully transparent pixels.
const PY = `
import sys, zipfile, zlib, struct
z = zipfile.ZipFile(sys.argv[1])
print(z.testzip())
for i in z.infolist():
    d = z.read(i)
    w, h, bd, ct = struct.unpack('>IIBB', d[16:26])
    pos, idat = 8, b''
    while pos < len(d):
        l = struct.unpack('>I', d[pos:pos+4])[0]; t = d[pos+4:pos+8]
        if t == b'IDAT': idat += d[pos+8:pos+8+l]
        pos += 12 + l
    raw = zlib.decompress(idat)
    # count scanlines' alpha only on the first filtered row type 0/1 is unreliable; decode fully
    stride = w * 4; out = bytearray(h * stride); prev = bytearray(stride)
    for y in range(h):
        f = raw[y*(stride+1)]; line = bytearray(raw[y*(stride+1)+1:(y+1)*(stride+1)])
        for x in range(stride):
            a = line[x-4] if x >= 4 else 0; b = prev[x]; c = prev[x-4] if x >= 4 else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p-a), abs(p-b), abs(p-c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out[y*stride:(y+1)*stride] = line; prev = line
    transparent = sum(1 for k in range(3, len(out), 4) if out[k] == 0)
    print(i.filename, i.compress_type, w, h, ct, transparent)
    break
print(len(z.infolist()), z.infolist()[0].filename, z.infolist()[-1].filename)
`;

function validate(b64: string) {
  const f = join(mkdtempSync(join(tmpdir(), "mcpng-")), "p.zip");
  writeFileSync(f, Buffer.from(b64, "base64"));
  const lines = execFileSync("python3", ["-c", PY, f], { maxBuffer: 1 << 26 })
    .toString()
    .trim()
    .split("\n");
  const unzip = execFileSync("unzip", ["-t", f]).toString();
  return { lines, unzip };
}

for (const target of ["memory", "opfs"] as const) {
  test(`transparent PNG sequence to ${target}: valid ZIP, RGBA frames with transparency, project_0001…`, async ({
    page,
  }) => {
    await page.goto("/?sample=synthetic");
    const r = await page.evaluate(
      (target) =>
        window.__mc.exportPngSeqClip({ seconds: 0.5, fps: 30, ground: "transparent", target }),
      target,
    );
    if (!r.ok) throw new Error(r.error);
    const v = validate(r.b64);
    console.log(
      `PNGSEQ ${target} frames=${r.frames} size=${r.size} estimate=${r.estimate} ceiling=${r.ceiling} | ${v.lines.join(" | ")}`,
    );
    expect(v.lines[0]).toBe("None");
    expect(v.unzip).toMatch(/No errors detected/);
    const [name, method, w, h, ct, transparent] = v.lines[1]!.split(" ");
    expect([name, method, w, h, ct]).toEqual(["project_0001.png", "0", "1920", "1080", "6"]);
    expect(Number(transparent)).toBeGreaterThan(1_000_000);
    expect(v.lines[2]).toBe("15 project_0001.png project_0015.png");
    expect(r.estimate).toBeGreaterThan(r.size * 0.7);
    expect(r.estimate).toBeLessThan(r.size * 1.3);
  });
}

test("a set start number carries into the names", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  const r = await page.evaluate(() =>
    window.__mc.exportPngSeqClip({
      seconds: 0.2,
      fps: 30,
      ground: "#0B0B0E",
      target: "memory",
      startNumber: 86400,
    }),
  );
  if (!r.ok) throw new Error(r.error);
  expect(validate(r.b64).lines.at(-1)).toBe("6 project_86400.png project_86405.png");
});

test("cancel mid-export: ExportCancelled, and no project.zip is left in the folder", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  const r = await page.evaluate(() =>
    window.__mc.exportPngSeqClip({
      seconds: 1,
      fps: 30,
      ground: "transparent",
      target: "opfs",
      cancelAt: 12,
    }),
  );
  console.log(`CANCEL ${JSON.stringify(r)}`);
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.error).toMatch(/^Error: export cancelled|ExportCancelled/);
  expect(r.opfsFiles).not.toContain("project.zip");
});
