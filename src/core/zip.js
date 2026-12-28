// A small ZIP reader and writer. Backups are ordinary ZIP files, so people can
// open them without this app, and large photo collections never have to fit in one string.
import { UserError } from './fields.js';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
const damaged = () => new UserError('That backup file is damaged or incomplete. Try another copy.');
const record = (size, fill) => { const v = new DataView(new ArrayBuffer(size)); fill(v); return v.buffer; };

/** files: [{name, blob}]. Stored without compression: photos are compressed already. */
export async function makeZip(files, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const body = []; const index = [];
  let at = 0; let indexSize = 0;
  for (const { name, blob } of files) {
    const label = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const common = (v, o) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, crc, true); v.setUint32(o + 14, blob.size, true); v.setUint32(o + 18, blob.size, true); v.setUint16(o + 22, label.length, true);
    };
    index.push(record(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, at, true); }), label);
    body.push(record(30, (v) => { v.setUint32(0, 0x04034b50, true); common(v, 4); }), label, blob);
    at += 30 + label.length + blob.size;
    indexSize += 46 + label.length;
  }
  if (at + indexSize > 0xffffffff || files.length > 0xffff) throw new UserError('Your images are too large for one backup file (4 GB). Remove some and try again.');
  const end = record(22, (v) => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, indexSize, true); v.setUint32(16, at, true); });
  return new Blob([...body, ...index, end], { type: 'application/zip' });
}

/** Returns Map(name -> async () => bytes). Every file is checked against its checksum when read. */
export async function readZip(blob) {
  const view = async (from, size) => new DataView(await blob.slice(from, from + size).arrayBuffer());
  try {
    const tailAt = Math.max(0, blob.size - 65557);
    const tail = await view(tailAt, blob.size - tailAt);
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw damaged();
    const index = await view(tail.getUint32(e + 16, true), tail.getUint32(e + 12, true));
    const files = new Map();
    for (let p = 0, n = tail.getUint16(e + 10, true); n > 0; n--) {
      if (index.getUint32(p, true) !== 0x02014b50) throw damaged();
      const [method, crc, size, label] = [index.getUint16(p + 10, true), index.getUint32(p + 16, true), index.getUint32(p + 20, true), index.getUint16(p + 28, true)];
      const at = index.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(index.buffer, p + 46, label));
      files.set(name, async () => {
        const head = await view(at, 30);
        const start = at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        let part = blob.slice(start, start + size);
        // Someone may have unpacked and re-zipped a backup, which compresses it.
        if (method === 8) part = new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw')));
        const bytes = new Uint8Array(await part.arrayBuffer());
        if (crc32(bytes) !== crc) throw damaged();
        return bytes;
      });
      p += 46 + label + index.getUint16(p + 30, true) + index.getUint16(p + 32, true);
    }
    return files;
  } catch (err) {
    throw err instanceof UserError ? err : damaged();
  }
}
