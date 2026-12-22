// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Minimal ISO-BMFF box reader — enough to verify what mp4-muxer wrote: box order, the sample entry's colr/nclx
// (range flag) and the movie duration (S6; roles 6 + 7 golden-container condition).
export interface Box {
  type: string;
  start: number; // first byte after the header
  end: number;
}

const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

export function boxes(buf: Uint8Array, start = 0, end = buf.length): Box[] {
  const view = new DataView(buf.buffer, buf.byteOffset);
  const out: Box[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = view.getUint32(pos);
    const type = String.fromCharCode(...buf.subarray(pos + 4, pos + 8));
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(pos + 8));
      header = 16;
    } else if (size === 0) size = end - pos;
    out.push({ type, start: pos + header, end: pos + size });
    pos += size;
  }
  return out;
}

export function findBox(buf: Uint8Array, path: readonly string[]): Box | null {
  let start = 0;
  let end = buf.length;
  let found: Box | null = null;
  for (const [i, type] of path.entries()) {
    found = boxes(buf, start, end).find((b) => b.type === type) ?? null;
    if (!found) return null;
    start = found.start;
    end = found.end;
    // stsd holds a version/flags word and an entry count before its sample entries; avc1 has 78 bytes of fields
    if (type === "stsd" && i < path.length - 1) start += 8;
    else if (type === "avc1" && i < path.length - 1) start += 78;
    else if (!CONTAINERS.has(type) && i < path.length - 1 && type !== "stsd") start = found.start;
  }
  return found;
}

// colr/nclx: primaries, transfer, matrix (u16 each), then full_range_flag in the top bit.
export function readNclx(
  buf: Uint8Array,
  colr: Box,
): { primaries: number; transfer: number; matrix: number; fullRange: boolean } {
  const view = new DataView(buf.buffer, buf.byteOffset);
  const kind = String.fromCharCode(...buf.subarray(colr.start, colr.start + 4));
  if (kind !== "nclx") throw new Error(`colr is ${kind}, not nclx`);
  return {
    primaries: view.getUint16(colr.start + 4),
    transfer: view.getUint16(colr.start + 6),
    matrix: view.getUint16(colr.start + 8),
    fullRange: (buf[colr.start + 10]! & 0x80) !== 0,
  };
}
