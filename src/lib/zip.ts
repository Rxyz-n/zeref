// Zip files for board files (.zeref): written with stored, uncompressed
// entries, so writing only joins blobs and reading only slices the file.
// Zip64 where sizes, offsets or the entry count need it. Reads stored and
// deflated entries, the latter for files zipped again by another tool.

import { createCRC32 } from "hash-wasm";

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;
// General purpose flags: names are UTF-8; the entry is encrypted.
const UTF8 = 0x0800;
const ENCRYPTED = 0x0001;
const STORED = 0;
const DEFLATED = 8;
// Most a deflated entry may unpack to, read into memory whole.
const MAX_INFLATED = 1024 * 1024 * 1024;

export interface ZipInput {
  name: string;
  data: Blob;
}

export interface ZipEntry {
  name: string;
  // Unpacked size, as the file says.
  size: number;
  // The entry's contents, typed `type`. Rejects when the file is damaged.
  blob(type?: string): Promise<Blob>;
}

// The zip of `inputs`, stored as is. The blobs are joined, not copied, but
// each is read once for its checksum.
export async function writeZip(inputs: ZipInput[]): Promise<Blob> {
  const encoder = new TextEncoder();
  const { time, date } = dosTime(new Date());
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, data } of inputs) {
    const nameBytes = encoder.encode(name);
    const crc = await crc32(data);
    const size = data.size;
    const large = size >= MAX32;

    const local = new DataView(
      new ArrayBuffer(30 + nameBytes.length + (large ? 20 : 0)),
    );
    local.setUint32(0, LOCAL, true);
    local.setUint16(4, large ? 45 : 20, true);
    local.setUint16(6, UTF8, true);
    local.setUint16(8, STORED, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, large ? MAX32 : size, true);
    local.setUint32(22, large ? MAX32 : size, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, large ? 20 : 0, true);
    new Uint8Array(local.buffer).set(nameBytes, 30);
    if (large) {
      const at = 30 + nameBytes.length;
      local.setUint16(at, 1, true);
      local.setUint16(at + 2, 16, true);
      local.setBigUint64(at + 4, BigInt(size), true);
      local.setBigUint64(at + 12, BigInt(size), true);
    }
    parts.push(local.buffer, data);

    // Sizes and offset all go in the zip64 field when one needs it.
    const zip64 = large || offset >= MAX32;
    const entry = new DataView(
      new ArrayBuffer(46 + nameBytes.length + (zip64 ? 28 : 0)),
    );
    entry.setUint32(0, CENTRAL, true);
    entry.setUint16(4, 45, true);
    entry.setUint16(6, zip64 ? 45 : 20, true);
    entry.setUint16(8, UTF8, true);
    entry.setUint16(10, STORED, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, zip64 ? MAX32 : size, true);
    entry.setUint32(24, zip64 ? MAX32 : size, true);
    entry.setUint16(28, nameBytes.length, true);
    entry.setUint16(30, zip64 ? 28 : 0, true);
    entry.setUint32(42, zip64 ? MAX32 : offset, true);
    new Uint8Array(entry.buffer).set(nameBytes, 46);
    if (zip64) {
      const at = 46 + nameBytes.length;
      entry.setUint16(at, 1, true);
      entry.setUint16(at + 2, 24, true);
      entry.setBigUint64(at + 4, BigInt(size), true);
      entry.setBigUint64(at + 12, BigInt(size), true);
      entry.setBigUint64(at + 20, BigInt(offset), true);
    }
    central.push(new Uint8Array(entry.buffer));
    offset += local.byteLength + size;
  }

  const count = inputs.length;
  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const centralOffset = offset;
  parts.push(...central);
  const zip64 =
    count >= MAX16 || centralSize >= MAX32 || centralOffset >= MAX32;
  if (zip64) {
    const end64 = new DataView(new ArrayBuffer(56 + 20));
    end64.setUint32(0, END64, true);
    end64.setBigUint64(4, 44n, true);
    end64.setUint16(12, 45, true);
    end64.setUint16(14, 45, true);
    end64.setBigUint64(24, BigInt(count), true);
    end64.setBigUint64(32, BigInt(count), true);
    end64.setBigUint64(40, BigInt(centralSize), true);
    end64.setBigUint64(48, BigInt(centralOffset), true);
    end64.setUint32(56, LOCATOR64, true);
    end64.setBigUint64(64, BigInt(centralOffset + centralSize), true);
    end64.setUint32(72, 1, true);
    parts.push(end64.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, zip64 ? MAX16 : count, true);
  end.setUint16(10, zip64 ? MAX16 : count, true);
  end.setUint32(12, zip64 ? MAX32 : centralSize, true);
  end.setUint32(16, zip64 ? MAX32 : centralOffset, true);
  parts.push(end.buffer);
  return new Blob(parts, { type: "application/zip" });
}

// The entries of the zip `file`, reading only its central directory.
// Rejects when it isn't a zip, has more than `maxEntries` entries, or uses
// encryption or a compression other than deflate.
export async function readZip(
  file: Blob,
  maxEntries: number,
): Promise<ZipEntry[]> {
  const read = async (start: number, length: number) => {
    if (start < 0 || start + length > file.size) throw damaged();
    return new DataView(await file.slice(start, start + length).arrayBuffer());
  };

  // The end record is last, after a comment of up to 64 KB.
  const tailStart = Math.max(0, file.size - 22 - MAX16);
  const tail = await read(tailStart, file.size - tailStart);
  let endAt = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === END) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw damaged();
  let count: number = tail.getUint16(endAt + 10, true);
  let centralSize: number = tail.getUint32(endAt + 12, true);
  let centralOffset: number = tail.getUint32(endAt + 16, true);
  if (count === MAX16 || centralSize === MAX32 || centralOffset === MAX32) {
    const locator = await read(tailStart + endAt - 20, 20);
    if (locator.getUint32(0, true) !== LOCATOR64) throw damaged();
    const end64 = await read(Number(locator.getBigUint64(8, true)), 56);
    if (end64.getUint32(0, true) !== END64) throw damaged();
    count = Number(end64.getBigUint64(32, true));
    centralSize = Number(end64.getBigUint64(40, true));
    centralOffset = Number(end64.getBigUint64(48, true));
  }
  if (count > maxEntries) throw new Error("Too many zip entries");

  const directory = await read(centralOffset, centralSize);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > centralSize || directory.getUint32(p, true) !== CENTRAL) {
      throw damaged();
    }
    const flags = directory.getUint16(p + 8, true);
    const method = directory.getUint16(p + 10, true);
    let packed: number = directory.getUint32(p + 20, true);
    let size: number = directory.getUint32(p + 24, true);
    const nameLength = directory.getUint16(p + 28, true);
    const extraLength = directory.getUint16(p + 30, true);
    const commentLength = directory.getUint16(p + 32, true);
    let offset: number = directory.getUint32(p + 42, true);
    const nameAt = p + 46;
    const extraEnd = nameAt + nameLength + extraLength;
    if (extraEnd + commentLength > centralSize) throw damaged();
    const name = decoder.decode(
      new Uint8Array(
        directory.buffer,
        directory.byteOffset + nameAt,
        nameLength,
      ),
    );
    // The zip64 field holds, in order, the ones set to MAX32.
    for (let at = nameAt + nameLength; at + 4 <= extraEnd;) {
      const id = directory.getUint16(at, true);
      const length = directory.getUint16(at + 2, true);
      if (id === 1) {
        let q = at + 4;
        const next = () => {
          if (q + 8 > at + 4 + length) throw damaged();
          const value = Number(directory.getBigUint64(q, true));
          q += 8;
          return value;
        };
        if (size === MAX32) size = next();
        if (packed === MAX32) packed = next();
        if (offset === MAX32) offset = next();
      }
      at += 4 + length;
    }
    if (flags & ENCRYPTED) throw new Error("Encrypted zip entry");
    if (method !== STORED && method !== DEFLATED) {
      throw new Error(`Unsupported zip compression ${method}`);
    }
    if (offset + packed > file.size) throw damaged();
    entries.push({
      name,
      size,
      blob: async (type) => {
        const local = await read(offset, 30);
        if (local.getUint32(0, true) !== LOCAL) throw damaged();
        const start =
          offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        if (start + packed > file.size) throw damaged();
        const raw = file.slice(start, start + packed, type);
        if (method === STORED) return raw;
        if (size > MAX_INFLATED) throw new Error("Zip entry too large");
        const inflated = await new Response(
          raw
            .stream()
            .pipeThrough(new DecompressionStream("deflate-raw"))
            .pipeThrough(limitTo(size)),
        ).arrayBuffer();
        return new Blob([inflated], { type });
      },
    });
    p = extraEnd + commentLength;
  }
  return entries;
}

function damaged() {
  return new Error("Damaged zip file");
}

// Fails once the stream passes `size` bytes: what the file says it unpacks
// to, so a small entry can't unpack into a huge one.
function limitTo(size: number) {
  let total = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > size) throw damaged();
      controller.enqueue(chunk);
    },
  });
}

async function crc32(data: Blob) {
  const hasher = await createCRC32();
  const reader = data.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hasher.update(value);
  }
  return parseInt(hasher.digest("hex"), 16);
}

// MS-DOS date and time, local, as zip stores them.
function dosTime(at: Date) {
  return {
    time:
      (at.getHours() << 11) |
      (at.getMinutes() << 5) |
      Math.floor(at.getSeconds() / 2),
    date:
      ((Math.max(at.getFullYear(), 1980) - 1980) << 9) |
      ((at.getMonth() + 1) << 5) |
      at.getDate(),
  };
}
