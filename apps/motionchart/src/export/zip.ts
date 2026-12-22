// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// In-repo STORE-only ZIP writer for the PNG sequence (04 §4; roles 6 + 7 preferred it to a dependency: zero
// third-party code, and the ZIP32 limits and memory ceiling are ours to own). PNGs are already compressed, so
// entries are stored, each written whole with its CRC in the local header (no data descriptors). A fixed DOS
// timestamp keeps the archive deterministic.
export interface Sink {
  write(chunk: Uint8Array): Promise<void>;
}

export class ZipLimitError extends Error {}

const MAX_ENTRIES = 0xffff;
const MAX_OFFSET = 0xffffffff;
const LOCAL = 30;
const CENTRAL = 46;
const END = 22;
const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Archive size for n entries of ~bytesPerEntry each with names of nameLength bytes; throws before any frame
// is rendered if ZIP32 cannot hold it (65,535 entries; every offset and the directory under 4 GiB).
export function planZip(entries: number, bytesPerEntry: number, nameLength: number): number {
  if (entries > MAX_ENTRIES) {
    throw new ZipLimitError(
      `${entries} frames is over the ZIP limit of ${MAX_ENTRIES} files — shorten the export or lower the fps`,
    );
  }
  const total = entries * (LOCAL + nameLength + bytesPerEntry + CENTRAL + nameLength) + END;
  if (total > MAX_OFFSET) {
    throw new ZipLimitError(
      `≈${(total / 1e9).toFixed(2)} GB is over the ZIP limit of 4.29 GB — shorten the export or lower the resolution`,
    );
  }
  return total;
}

export class ZipWriter {
  private offset = 0;
  private central: Uint8Array[] = [];
  private count = 0;

  constructor(private readonly sink: Sink) {}

  async add(name: string, data: Uint8Array): Promise<void> {
    if (this.count >= MAX_ENTRIES) throw new ZipLimitError(`more than ${MAX_ENTRIES} entries`);
    const nameBytes = new TextEncoder().encode(name);
    const crc = crc32(data);
    if (this.offset + LOCAL + nameBytes.length + data.length > MAX_OFFSET)
      throw new ZipLimitError("archive passed 4 GiB");
    const local = new Uint8Array(LOCAL + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0, true); // flags
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, DOS_TIME, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, LOCAL);

    const central = new Uint8Array(CENTRAL + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, DOS_TIME, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, this.offset, true);
    central.set(nameBytes, CENTRAL);

    await this.sink.write(local);
    await this.sink.write(data);
    this.offset += local.length + data.length;
    this.central.push(central);
    this.count++;
  }

  async finish(): Promise<void> {
    const start = this.offset;
    let size = 0;
    for (const c of this.central) {
      await this.sink.write(c);
      size += c.length;
    }
    if (start + size > MAX_OFFSET) throw new ZipLimitError("central directory passed 4 GiB");
    const end = new Uint8Array(END);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, this.count, true);
    ev.setUint16(10, this.count, true);
    ev.setUint32(12, size, true);
    ev.setUint32(16, start, true);
    await this.sink.write(end);
  }
}

// Held in memory (no File System Access): chunks kept as written, joined once at the end.
export function memorySink(): Sink & {
  bytes(): Uint8Array;
  blob(type: string): Blob;
  size(): number;
} {
  const chunks: Uint8Array[] = [];
  let n = 0;
  return {
    write: async (c) => {
      chunks.push(c);
      n += c.length;
    },
    size: () => n,
    // the download path: a Blob over the chunks, without joining them into one more copy first
    blob: (type) => new Blob(chunks as BlobPart[], { type }),
    bytes: () => {
      const out = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) {
        out.set(c, o);
        o += c.length;
      }
      return out;
    },
  };
}
