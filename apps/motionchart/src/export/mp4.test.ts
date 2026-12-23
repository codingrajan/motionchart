// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// The MP4 container, built from synthetic H.264 chunks: this host's Chromium has no H.264 encoder, so the
// structure is verified without one (S6). Box order, the colr/nclx limited-range flag and the duration.
import { describe, expect, it } from "vitest";
import { COLOR, avcCodecString } from "./encoder";
import { createMp4Muxer } from "./mp4";
import { boxes, findBox, readNclx } from "./mp4box";

describe("avcCodecString (High profile, level from macroblock size and rate — Table A-1)", () => {
  it.each([
    [1280, 720, 30, "avc1.64001f"],
    [1920, 1080, 24000 / 1001, "avc1.640028"],
    [1920, 1080, 30, "avc1.640028"],
    [1920, 1080, 60, "avc1.64002a"],
    [3840, 2160, 30, "avc1.640033"],
  ])("%dx%d@%d → %s", (w, h, fps, codec) => {
    expect(avcCodecString(w, h, fps)).toBe(codec);
  });
});

describe("MP4 container from synthetic chunks", () => {
  // an avcC record: version 1, profile 100 (High), level 40; the muxer copies it into the sample entry
  const avcC = new Uint8Array([
    1, 100, 0, 40, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 40, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80,
  ]);
  const mux = createMp4Muxer({ width: 1920, height: 1080, fps: 30 });
  const meta = {
    decoderConfig: {
      codec: "avc1.640028",
      codedWidth: 1920,
      codedHeight: 1080,
      description: avcC,
      colorSpace: COLOR.avc,
    },
  };
  for (let n = 0; n < 90; n++) {
    const us = Math.round((n * 1e6) / 30);
    mux.addRaw(
      new Uint8Array([0, 0, 0, 1, 0x65, n & 255]),
      n % 60 === 0 ? "key" : "delta",
      us,
      Math.round(((n + 1) * 1e6) / 30) - us,
      n === 0 ? meta : undefined,
    );
  }
  const buf = new Uint8Array(mux.finalize());

  it("top level is ftyp, moov, mdat — fast start (moov before the media)", () => {
    expect(boxes(buf).map((b) => b.type)).toEqual(["ftyp", "moov", "mdat"]);
  });
  it("the sample entry is avc1 with an nclx colr: BT.709 primaries/transfer/matrix, limited range", () => {
    const colr = findBox(buf, ["moov", "trak", "mdia", "minf", "stbl", "stsd", "avc1", "colr"]);
    expect(colr).not.toBeNull();
    expect(readNclx(buf, colr!)).toEqual({
      primaries: 1,
      transfer: 1,
      matrix: 1,
      fullRange: false,
    });
  });
  it("the movie lasts 90 frames at 30 fps: 3 s, the last frame included", () => {
    const mvhd = findBox(buf, ["moov", "mvhd"])!;
    const view = new DataView(buf.buffer, buf.byteOffset);
    const timescale = view.getUint32(mvhd.start + 12);
    const duration = view.getUint32(mvhd.start + 16);
    expect(duration / timescale).toBeCloseTo(3, 3);
  });
});

describe("every frame rate the editor offers makes an MP4", () => {
  const avcC = new Uint8Array([
    1, 100, 0, 40, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 40, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80,
  ]);
  it.each([24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60])("%d fps", (fps) => {
    const mux = createMp4Muxer({ width: 1920, height: 1080, fps });
    const at = (n: number) => Math.round((n * 1e6) / fps);
    for (let n = 0; n < 120; n++) {
      mux.addRaw(
        new Uint8Array([0, 0, 0, 1, 0x65, n & 255]),
        n === 0 ? "key" : "delta",
        at(n),
        at(n + 1) - at(n),
        n === 0
          ? { decoderConfig: { codec: "avc1.640028", description: avcC, colorSpace: COLOR.avc } }
          : undefined,
      );
    }
    const buf = new Uint8Array(mux.finalize());
    const mvhd = findBox(buf, ["moov", "mvhd"])!;
    const view = new DataView(buf.buffer, buf.byteOffset);
    expect(view.getUint32(mvhd.start + 16) / view.getUint32(mvhd.start + 12)).toBeCloseTo(
      120 / fps,
      2,
    );
    // stts: one run of 120 equal frames — constant frame rate, exact for the NTSC rates (1001 ticks each)
    const stts = findBox(buf, ["moov", "trak", "mdia", "minf", "stbl", "stts"])!;
    const u32 = (at: number) => view.getUint32(stts.start + at);
    expect([u32(4), u32(8), u32(12)]).toEqual([1, 120, Number.isInteger(fps) ? 1 : 1001]);
  });
});
