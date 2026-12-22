// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Minimal EBML (Matroska/WebM) reader — enough to verify and patch what the muxer wrote: Segment
// Duration and the track's Colour element (S6; S1 carry-overs). IDs keep their length marker bits,
// as the Matroska spec writes them (Segment = 0x18538067).
export interface Element {
  id: number;
  start: number; // first byte of the element's data
  size: number;
}

function vint(
  buf: Uint8Array,
  pos: number,
  keepMarker: boolean,
): { value: number; length: number } {
  const first = buf[pos]!;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + buf[pos + i]!;
  return { value, length };
}

function children(buf: Uint8Array, start: number, end: number): Element[] {
  const out: Element[] = [];
  let pos = start;
  while (pos < end) {
    const id = vint(buf, pos, true);
    const size = vint(buf, pos + id.length, false);
    const dataStart = pos + id.length + size.length;
    out.push({ id: id.value, start: dataStart, size: size.value });
    pos = dataStart + size.value;
  }
  return out;
}

export function findElement(buf: Uint8Array, path: readonly number[]): Element | null {
  let start = 0;
  let end = buf.length;
  let found: Element | null = null;
  for (const id of path) {
    found = children(buf, start, end).find((e) => e.id === id) ?? null;
    if (!found) return null;
    start = found.start;
    end = found.start + found.size;
  }
  return found;
}

export function readUint(buf: Uint8Array, e: Element): number {
  let v = 0;
  for (let i = 0; i < e.size; i++) v = v * 256 + buf[e.start + i]!;
  return v;
}

export function readFloat(buf: Uint8Array, e: Element): number {
  const view = new DataView(buf.buffer, buf.byteOffset + e.start, e.size);
  return e.size === 4 ? view.getFloat32(0) : view.getFloat64(0);
}

// Segment/Info/Duration, in TimestampScale units (ms for webm-muxer). The muxer writes the last
// block's timestamp, leaving out the last frame's own duration; the exporter writes the true end.
export function patchSegmentDuration(buf: Uint8Array, duration: number): void {
  const e = findElement(buf, [0x18538067, 0x1549a966, 0x4489]);
  if (!e) throw new Error("no Segment/Info/Duration element");
  const view = new DataView(buf.buffer, buf.byteOffset + e.start, e.size);
  if (e.size === 4) view.setFloat32(0, duration);
  else view.setFloat64(0, duration);
}
