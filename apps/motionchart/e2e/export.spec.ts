// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S6 export engine, in Chromium: WebM container fields, and decode-back colour — the file's tags must describe
// its pixels (BT.709, sRGB transfer, full range), proven by decoding with those tags and comparing to the
// source frame. The ticker must survive the encode on both grounds (S5b role-3 must-fix 2, on VP9).
import { expect, test } from "@playwright/test";
import { findElement, readFloat, readUint } from "../src/export/ebml";

test.setTimeout(240_000);

const W = 1920;
const H = 1080;
// bar centres of the six slots (x mid-track), a ground point, and a column through the ticker's last digit
const BOX_TOP = Math.round(0.39 * H);
const PITCH = (0.52 * H) / 6;
const FILL = Math.round(0.52 * H * 0.119);
const BARS: [number, number][] = Array.from({ length: 6 }, (_, s) => [
  800,
  Math.round(BOX_TOP + s * PITCH) + FILL / 2,
]);
const GROUND: [number, number] = [120, 340];
const TICKER: [number, number][] = Array.from({ length: 50 }, (_, i) => [1700, 800 + i * 4]);

for (const ground of ["#0B0B0E", "#F5F4F0"]) {
  test(`WebM on ${ground}: true duration, 709/sRGB/full tags, decode-back colours and ticker`, async ({
    page,
  }) => {
    await page.goto("/?sample=synthetic");
    const o = { format: "webm" as const, seconds: 2, fps: 30, ground, bitrate: 8_000_000 };
    const clip = await page.evaluate((o) => window.__mc.exportClip(o), o);
    const buf = Uint8Array.from(Buffer.from(clip.b64, "base64"));
    const seg = 0x18538067;
    const dur = readFloat(buf, findElement(buf, [seg, 0x1549a966, 0x4489])!);
    const colour = [seg, 0x1654ae6b, 0xae, 0xe0, 0x55b0];
    const tag = (id: number) => readUint(buf, findElement(buf, [...colour, id])!);
    console.log(
      `EXPORT ${ground} codec=${clip.codec} frames=${clip.frames} durationMs=${dur} encodeMs=${clip.encodeMs} ` +
        `encoderColorSpace=${JSON.stringify(clip.encoderColorSpace)} tags matrix=${tag(0x55b1)} transfer=${tag(0x55ba)} primaries=${tag(0x55bb)} range=${tag(0x55b9)} bytes=${buf.length}`,
    );
    expect(clip.frames).toBe(60);
    expect(dur).toBe(2000); // 60 frames × 33.3 ms: the last frame's duration included (S1 carry-over)
    expect([tag(0x55b1), tag(0x55ba), tag(0x55bb), tag(0x55b9)]).toEqual([1, 13, 1, 2]); // 709, sRGB, 709, full

    // golden container structure (roles 6 + 7): the Segment's children in order, clusters collapsed — a muxer
    // version that changes the layout fails here and is a recorded update
    const kids: string[] = [];
    let pos = findElement(buf, [seg])!.start;
    const end = pos + findElement(buf, [seg])!.size;
    const vint = (p: number, keep: boolean) => {
      let len = 1;
      while (!(buf[p]! & (0x80 >> (len - 1)))) len++;
      let v = keep ? buf[p]! : buf[p]! & (0xff >> len);
      for (let i = 1; i < len; i++) v = v * 256 + buf[p + i]!;
      return { v, len };
    };
    while (pos < end) {
      const id = vint(pos, true);
      const size = vint(pos + id.len, false);
      const name =
        {
          290298740: "SeekHead",
          357149030: "Info",
          374648427: "Tracks",
          524531317: "Cluster",
          475249515: "Cues",
          236: "Void",
        }[id.v] ?? id.v.toString(16);
      if (kids.at(-1) !== name) kids.push(name);
      pos += id.len + size.len + size.v;
    }
    console.log(`STRUCTURE ${ground} ${kids.join(",")}`);
    expect(kids).toEqual(["SeekHead", "Info", "Tracks", "Cluster", "Cues"]);

    // frame 7 sits in the head hold: a still image, so encode artefacts are at their smallest
    const src = await page.evaluate(([o, pts]) => window.__mc.sourceSamples(o, 7, pts), [
      o,
      [...BARS, GROUND, ...TICKER],
    ] as const);
    const dec = await page.evaluate(
      ([b64, pts]) => window.__mc.decodeSamples(b64, "video/webm", 7 / 30 + 0.001, pts),
      [clip.b64, [...BARS, GROUND, ...TICKER]] as const,
    );
    expect(dec.duration).toBeCloseTo(2, 2);
    const diff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    const report = BARS.map(
      (_, i) => `${src[i]}→${dec.samples[i]} (Δ${diff(src[i]!, dec.samples[i]!)})`,
    );
    console.log(`DECODE ${ground} bars ${report.join(" | ")} ground ${src[6]}→${dec.samples[6]}`);
    for (let i = 0; i <= 6; i++)
      expect(diff(src[i]!, dec.samples[i]!), `sample ${i}`).toBeLessThanOrEqual(6);

    // ticker: its source pixels differ from the ground; after encode the difference must survive
    const g = src[6]!;
    const lum = (p: number[]) => 0.2126 * p[0]! + 0.7152 * p[1]! + 0.0722 * p[2]!;
    const glyph = TICKER.map((_, i) => i + 7).filter(
      (i) => Math.abs(lum(src[i]!) - lum(g)) >= 4 && Math.abs(lum(src[i]!) - lum(g)) <= 40,
    );
    const srcStep = glyph.reduce((a, i) => a + Math.abs(lum(src[i]!) - lum(g)), 0) / glyph.length;
    const decStep =
      glyph.reduce((a, i) => a + Math.abs(lum(dec.samples[i]!) - lum(dec.samples[6]!)), 0) /
      glyph.length;
    console.log(
      `TICKER ${ground} glyph px=${glyph.length} source step=${srcStep.toFixed(2)} decoded step=${decStep.toFixed(2)}`,
    );
    expect(glyph.length).toBeGreaterThan(5);
    expect(decStep).toBeGreaterThan(srcStep * 0.7);
  });
}

test("MP4: H.264 where the browser has it; an honest refusal where it does not", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  const supported = await page.evaluate(
    async () =>
      (
        await VideoEncoder.isConfigSupported({
          codec: "avc1.640028",
          width: 1920,
          height: 1080,
          framerate: 30,
          bitrate: 8e6,
        })
      ).supported,
  );
  console.log(`MP4 H.264 encoder supported on this host: ${supported}`);
  const o = { format: "mp4" as const, seconds: 1, fps: 30, ground: "#0B0B0E", bitrate: 8_000_000 };
  if (!supported) {
    await expect(page.evaluate((o) => window.__mc.exportClip(o), o)).rejects.toThrow(
      /H\.264 \(avc1\.640028\) isn't available in this browser/,
    );
    return;
  }
  const clip = await page.evaluate((o) => window.__mc.exportClip(o), o);
  expect(clip.frames).toBe(30);
  expect(clip.codec).toBe("avc1.640028");
});

test("cancel mid-encode: the export rejects with ExportCancelled and returns no file", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  const r = await page.evaluate(async () => {
    try {
      await window.__mc.exportClip({
        format: "webm",
        seconds: 2,
        fps: 30,
        ground: "#0B0B0E",
        bitrate: 4_000_000,
        cancelAt: 20,
      });
      return "completed";
    } catch (e) {
      return String(e);
    }
  });
  expect(r).toMatch(/export cancelled/);
});
