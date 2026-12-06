import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeVic, encodePng, indexedToRgb, parseDisplay, parsePalette, screenText } from '../src';

describe('encodePng', () => {
  it('writes a valid RGB PNG', () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
    const png = encodePng(2, 2, rgb);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(2);
    const idatAt = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(idatAt + 4, idatAt + 4 + png.readUInt32BE(idatAt - 4)));
    expect([...raw]).toEqual([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  });

  it('crops and scales an indexed frame', () => {
    const frame = {
      width: 3,
      pixels: new Uint8Array([0, 1, 0, 1, 1, 1, 0, 0, 0]),
      palette: [
        [0, 0, 0],
        [9, 9, 9],
      ] as [number, number, number][],
    };
    const img = indexedToRgb(frame, { x: 1, y: 0, width: 1, height: 2 }, 2);
    expect(img).toMatchObject({ width: 2, height: 4 });
    expect([...img.rgb.subarray(0, 3)]).toEqual([9, 9, 9]);
  });
});

describe('VICE display and palette replies', () => {
  it('parses a display get body', () => {
    const head = Buffer.alloc(4 + 13 + 4);
    head.writeUInt32LE(13, 0);
    [4, 3, 1, 1, 2, 1].forEach((v, i) => head.writeUInt16LE(v, 4 + i * 2));
    head.writeUInt8(8, 16);
    head.writeUInt32LE(12, 17);
    const d = parseDisplay(Buffer.concat([head, Buffer.from([...Array(12).keys()])]));
    expect(d).toMatchObject({ width: 4, height: 3, innerX: 1, innerY: 1, innerWidth: 2, innerHeight: 1 });
    expect(d.pixels).toHaveLength(12);
    expect(parsePalette(Buffer.from([2, 0, 3, 1, 2, 3, 3, 4, 5, 6]))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });
});

describe('decodeVic', () => {
  const io = new Uint8Array(0x2f);
  io[0x11] = 0x1b; // screen on, 25 rows, yscroll 3
  io[0x16] = 0xc8; // 40 columns
  io[0x18] = 0x15; // screen $0400, charset $1000 (ROM)
  io[0x15] = 0b00000101; // sprites 0 and 2
  io[0x00] = 100;
  io[0x10] = 0b00000001; // sprite 0 x bit 8
  io[0x27] = 1; // sprite 0 white
  io[0x1a] = 1; // raster IRQ on
  io[0x12] = 0x32;
  io[0x20] = 14;
  io[0x21] = 6;

  it('decodes the default C64 setup with two sprites', () => {
    const v = decodeVic(io, 0x97, (a) => (a === 0x07f8 ? 0x20 : 0));
    expect(v).toMatchObject({
      mode: 'standard text',
      screenOn: true,
      rows: 25,
      columns: 40,
      scrollY: 3,
      bank: 0,
      screenAddress: 0x0400,
      charsetAddress: 0x1000,
      charsetIsRom: true,
      border: 'light blue',
      background: ['blue', 'black', 'black', 'black'],
      rasterIrqLine: 0x32,
      irqEnabled: ['raster'],
    });
    expect(v.sprites[0]).toMatchObject({
      enabled: true,
      x: 356,
      color: 'white',
      pointer: 0x20,
      dataAddress: 0x0800,
    });
    expect(v.sprites.filter((s) => s.enabled).map((s) => s.index)).toEqual([0, 2]);
  });

  it('names bitmap modes and other banks', () => {
    const bm = new Uint8Array(io);
    bm[0x11] = 0x3b;
    bm[0x16] = 0xd8;
    bm[0x18] = 0x78;
    const v = decodeVic(bm, 0x96); // bank 1: $4000
    expect(v).toMatchObject({
      mode: 'multicolor bitmap',
      bank: 1,
      screenAddress: 0x5c00,
      bitmapAddress: 0x6000,
    });
  });
});

describe('screenText', () => {
  it('turns screen codes into text', () => {
    const codes = new Uint8Array(1000).fill(32);
    [8, 5, 12, 12, 15, 32, 0x31].forEach((c, i) => (codes[i] = c)); // HELLO 1
    codes[40] = 0x80 + 18; // reversed R
    expect(screenText(codes, false)).toEqual(['HELLO 1', 'R']);
    expect(screenText(codes, true)[0]).toBe('hello 1');
  });
});
