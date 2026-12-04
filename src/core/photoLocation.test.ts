import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { isJpeg, UnreadableJpeg, withoutLocation } from './photoLocation';

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

/** An Exif APP1 segment: IFD0 with Orientation 6 and a GPS pointer, and a GPS IFD with latitude 55° 40′ 12″ N. */
function exif(little: boolean): number[] {
  const tiff = new DataView(new ArrayBuffer(92));
  const u16 = (at: number, value: number) => tiff.setUint16(at, value, little);
  const u32 = (at: number, value: number) => tiff.setUint32(at, value, little);
  tiff.setUint8(0, little ? 0x49 : 0x4d);
  tiff.setUint8(1, little ? 0x49 : 0x4d);
  u16(2, 42);
  u32(4, 8);
  // IFD0 at 8: two entries, then no next IFD.
  u16(8, 2);
  u16(10, 0x0112); u16(12, 3); u32(14, 1); u16(18, 6);
  u16(22, 0x8825); u16(24, 4); u32(26, 1); u32(30, 38);
  u32(34, 0);
  // GPS IFD at 38: GPSLatitudeRef 'N' inline, GPSLatitude as three rationals at 68.
  u16(38, 2);
  u16(40, 0x0001); u16(42, 2); u32(44, 2); tiff.setUint8(48, 0x4e);
  u16(52, 0x0002); u16(54, 5); u32(56, 3); u32(60, 68);
  u32(64, 0);
  u32(68, 55); u32(72, 1); u32(76, 40); u32(80, 1); u32(84, 12); u32(88, 1);
  return segment(0xe1, [...ascii('Exif\0\0'), ...new Uint8Array(tiff.buffer)]);
}

const SCAN_DATA = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];

function jpeg(little = true): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, ascii('JFIF\0')),
    ...exif(little),
    ...segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<exif:GPSLatitude>55,40.2N</exif:GPSLatitude>')),
    ...segment(0xed, ascii('Photoshop 3.0\0Copenhagen')),
    ...segment(0xdb, [0, 1, 2, 3]),
    ...segment(0xda, [1, 2, 3]),
    ...SCAN_DATA,
    0xff, 0xd9,
    ...ascii('appended depth map'),
  ]);
}

function exifOf(bytes: Uint8Array): DataView {
  for (let at = 2; at < bytes.length; ) {
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (bytes[at + 1] === 0xe1) return new DataView(bytes.buffer, bytes.byteOffset + at + 10, length - 8);
    at += 2 + length;
  }
  throw new Error('No Exif');
}

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe('withoutLocation', () => {
  for (const little of [true, false]) {
    it(`blanks the GPS fields and keeps the orientation (${little ? 'little' : 'big'}-endian Exif)`, () => {
      const out = exifOf(withoutLocation(jpeg(little)));
      expect(out.getUint16(8, little)).toBe(2);
      expect(out.getUint16(18, little)).toBe(6);
      expect(out.getUint32(30, little)).toBe(38);
      expect(out.getUint16(38, little)).toBe(0);
      expect(new Uint8Array(out.buffer, out.byteOffset + 38, 30).every((b) => b === 0)).toBe(true);
      expect(new Uint8Array(out.buffer, out.byteOffset + 68, 24).every((b) => b === 0)).toBe(true);
    });
  }

  it('clears a GPS value that runs past the end of the Exif data as far as it goes', () => {
    const photo = jpeg();
    const exifStart = 2 + 4 + 5;
    const tiff = exifStart + 10;
    photo[tiff + 60] = 80; // GPSLatitude's offset: its 24 bytes now start 12 from the end
    const out = exifOf(withoutLocation(photo));
    expect(new Uint8Array(out.buffer, out.byteOffset + 80, 12).every((b) => b === 0)).toBe(true);
  });

  it('drops XMP, IPTC and anything appended after the image, and keeps the image data byte for byte', () => {
    const out = withoutLocation(jpeg());
    expect(text(out)).not.toContain('GPSLatitude');
    expect(text(out)).not.toContain('Copenhagen');
    expect(text(out)).not.toContain('depth map');
    expect(text(out)).toContain('JFIF');
    expect(text(out).endsWith(text(new Uint8Array([...SCAN_DATA, 0xff, 0xd9])))).toBe(true);
  });

  it('leaves a photo without location as it was', () => {
    const plain = new Uint8Array([0xff, 0xd8, ...segment(0xdb, [0, 1]), ...segment(0xda, [1]), ...SCAN_DATA, 0xff, 0xd9]);
    expect(withoutLocation(plain)).toEqual(plain);
  });

  it('refuses what it cannot walk, so a photo is never shared with its location by mistake', () => {
    expect(() => withoutLocation(new TextEncoder().encode('\x89PNG\r\n'))).toThrow(UnreadableJpeg);
    expect(() => withoutLocation(jpeg().subarray(0, 40))).toThrow(UnreadableJpeg);
    const broken = jpeg();
    broken[2 + 2 + 5 + 2 + 10] = 0x58; // the Exif byte order
    expect(() => withoutLocation(broken)).toThrow(UnreadableJpeg);
  });

  it('keeps a real photo decoding to the same pixels, the same way up', async () => {
    const photo = await sharp({ create: { width: 64, height: 32, channels: 3, background: { r: 200, g: 40, b: 90 } } })
      .composite([{ input: Buffer.from('<svg width="64" height="32"><text x="4" y="24" font-size="20">2:01.3</text></svg>') }])
      .jpeg({ progressive: true })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const bytes = new Uint8Array(photo);
    expect(isJpeg(bytes)).toBe(true);
    const out = withoutLocation(bytes);
    expect((await sharp(out).metadata()).orientation).toBe(6);
    const pixels = (image: Uint8Array) => sharp(image).rotate().raw().toBuffer();
    expect(await pixels(out)).toEqual(await pixels(bytes));
  });
});
