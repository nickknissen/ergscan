/**
 * Removing where a photo was taken before it is shared, without touching its pixels: a report of a
 * wrong reading has to decode exactly as the app read it, orientation included.
 */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP1 = 0xe1;
const APP13 = 0xed;
const TEM = 0x01;
const RST0 = 0xd0;
const RST7 = 0xd7;
const GPS_IFD_POINTER = 0x8825;
/** Bytes per value of each TIFF field type, by type number. */
const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

export class UnreadableJpeg extends Error {}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === SOI && bytes[2] === 0xff;
}

/**
 * The JPEG in `bytes` with its location gone: the Exif GPS fields are blanked, and XMP and IPTC
 * metadata, which can repeat the location, are dropped, as is anything after the image (the extra
 * pictures some phones append). Everything that decodes the image is kept byte for byte. Throws
 * UnreadableJpeg when the file isn't laid out as JPEG should be, so the caller never shares a photo
 * whose location might still be in it.
 */
export function withoutLocation(bytes: Uint8Array): Uint8Array {
  if (!isJpeg(bytes)) throw new UnreadableJpeg('Not a JPEG');
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) throw new UnreadableJpeg(`No marker at ${at}`);
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === EOI) {
      parts.push(bytes.subarray(at, at + 2));
      return concat(parts);
    }
    if (marker === TEM || (marker >= RST0 && marker <= RST7)) {
      parts.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) break;
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (end > bytes.length || end < at + 4) throw new UnreadableJpeg(`Segment at ${at} runs past the end`);
    const segment = bytes.subarray(at, end);
    if (marker === APP1 && startsWith(segment, 4, 'Exif\0\0')) parts.push(exifWithoutGps(segment));
    else if (marker !== APP1 && marker !== APP13) parts.push(segment);
    at = end;
    if (marker === SOS) {
      const dataEnd = endOfScan(bytes, at);
      parts.push(bytes.subarray(at, dataEnd));
      at = dataEnd;
    }
  }
  throw new UnreadableJpeg('No end of image');
}

/** Where the entropy-coded data that starts at `from` ends: at the next marker that isn't a stuffed byte or a restart. */
function endOfScan(bytes: Uint8Array, from: number): number {
  for (let at = from; at + 1 < bytes.length; at++) {
    if (bytes[at] !== 0xff) continue;
    const next = bytes[at + 1]!;
    if (next !== 0 && next !== 0xff && !(next >= RST0 && next <= RST7)) return at;
  }
  return bytes.length;
}

/** A copy of the APP1 Exif `segment` whose GPS fields, and the values they point to, are zeroed. */
function exifWithoutGps(segment: Uint8Array): Uint8Array {
  const copy = segment.slice();
  const tiff = 10;
  const view = new DataView(copy.buffer, copy.byteOffset + tiff, copy.byteLength - tiff);
  const order = String.fromCharCode(copy[tiff]!, copy[tiff + 1]!);
  if (order !== 'II' && order !== 'MM') throw new UnreadableJpeg('Unknown Exif byte order');
  const little = order === 'II';
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const inside = (at: number, length: number) => at >= 0 && at + length <= view.byteLength;

  if (!inside(0, 8) || u16(2) !== 42) throw new UnreadableJpeg('Not a TIFF header');
  const ifd0 = u32(4);
  if (!inside(ifd0, 2) || !inside(ifd0 + 2, u16(ifd0) * 12)) throw new UnreadableJpeg('IFD0 runs past the end');
  for (let i = 0; i < u16(ifd0); i++) {
    const entry = ifd0 + 2 + i * 12;
    if (u16(entry) !== GPS_IFD_POINTER) continue;
    const gps = u32(entry + 8);
    if (!inside(gps, 2)) throw new UnreadableJpeg('GPS IFD outside the Exif data');
    const count = u16(gps);
    if (!inside(gps + 2, count * 12 + 4)) throw new UnreadableJpeg('GPS IFD runs past the end');
    for (let j = 0; j < count; j++) {
      const field = gps + 2 + j * 12;
      const size = (TYPE_SIZES[u16(field + 2)] ?? 1) * u32(field + 4);
      if (size <= 4) continue;
      // A value that runs past the end is cleared as far as it goes.
      const offset = u32(field + 8);
      if (offset < view.byteLength) copy.fill(0, tiff + offset, tiff + Math.min(offset + size, view.byteLength));
    }
    // An empty GPS IFD: no fields, and no next IFD.
    copy.fill(0, tiff + gps, tiff + gps + 2 + count * 12 + 4);
  }
  return copy;
}

function startsWith(bytes: Uint8Array, at: number, text: string): boolean {
  if (bytes.length < at + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
