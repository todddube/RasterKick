/**
 * The VIC-II's state in plain words (spec E2) and the text on the screen (for agents and the
 * screen view): decoded from $D000–$D02E, CIA 2 port A ($DD00) and RAM.
 */

export const COLOR_NAMES = [
  'black',
  'white',
  'red',
  'cyan',
  'purple',
  'green',
  'blue',
  'yellow',
  'orange',
  'brown',
  'light red',
  'dark grey',
  'grey',
  'light green',
  'light blue',
  'light grey',
] as const;

export interface SpriteState {
  readonly index: number;
  readonly enabled: boolean;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly multicolor: boolean;
  readonly expandX: boolean;
  readonly expandY: boolean;
  readonly behindBackground: boolean;
  /** Pointer byte from the screen's sprite pointers, and the data address it gives. */
  readonly pointer?: number;
  readonly dataAddress?: number;
}

export interface VicState {
  readonly mode: string;
  readonly screenOn: boolean;
  readonly rows: 24 | 25;
  readonly columns: 38 | 40;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly bank: number;
  readonly bankBase: number;
  readonly screenAddress: number;
  readonly charsetAddress?: number;
  /** True when the character set comes from the character ROM (banks 0 and 2, $1000–$1FFF). */
  readonly charsetIsRom?: boolean;
  readonly bitmapAddress?: number;
  readonly lowercase: boolean;
  readonly border: string;
  readonly background: readonly string[];
  readonly rasterIrqLine: number;
  readonly irqEnabled: readonly string[];
  readonly irqPending: readonly string[];
  readonly sprites: readonly SpriteState[];
}

const colour = (v: number): string => COLOR_NAMES[v & 15]!;
const IRQ_BITS = ['raster', 'sprite-background', 'sprite-sprite', 'light pen'];

/**
 * @param io     the 47 bytes $D000–$D02E (read from the I/O bank)
 * @param dd00   CIA 2 port A: bits 0–1 select the VIC bank (inverted)
 * @param readRam reads RAM as the VIC-II sees it (for the sprite pointers); optional
 */
export function decodeVic(io: Uint8Array, dd00: number, readRam?: (address: number) => number): VicState {
  const r = (a: number): number => io[a - 0xd000] ?? 0;
  const d011 = r(0xd011);
  const d016 = r(0xd016);
  const d018 = r(0xd018);
  const ecm = (d011 & 0x40) !== 0;
  const bmm = (d011 & 0x20) !== 0;
  const mcm = (d016 & 0x10) !== 0;
  const mode =
    ecm && (bmm || mcm)
      ? 'invalid (ECM with bitmap or multicolor: shows black)'
      : ecm
        ? 'extended background colour text'
        : bmm
          ? mcm
            ? 'multicolor bitmap'
            : 'hires bitmap'
          : mcm
            ? 'multicolor text'
            : 'standard text';
  const bank = 3 - (dd00 & 3);
  const bankBase = bank * 0x4000;
  const screenAddress = bankBase + ((d018 >> 4) & 15) * 0x400;
  const charOffset = ((d018 >> 1) & 7) * 0x800;
  const charsetIsRom = (bank === 0 || bank === 2) && (charOffset === 0x1000 || charOffset === 0x1800);
  const sprites: SpriteState[] = [];
  for (let i = 0; i < 8; i++) {
    const bit = 1 << i;
    const pointer = readRam?.(screenAddress + 0x3f8 + i);
    sprites.push({
      index: i,
      enabled: (r(0xd015) & bit) !== 0,
      x: r(0xd000 + i * 2) | (r(0xd010) & bit ? 256 : 0),
      y: r(0xd001 + i * 2),
      color: colour(r(0xd027 + i)),
      multicolor: (r(0xd01c) & bit) !== 0,
      expandX: (r(0xd01d) & bit) !== 0,
      expandY: (r(0xd017) & bit) !== 0,
      behindBackground: (r(0xd01b) & bit) !== 0,
      ...(pointer !== undefined ? { pointer, dataAddress: bankBase + pointer * 64 } : {}),
    });
  }
  const bits = (v: number): string[] => IRQ_BITS.filter((_, i) => v & (1 << i));
  return {
    mode,
    screenOn: (d011 & 0x10) !== 0,
    rows: d011 & 0x08 ? 25 : 24,
    columns: d016 & 0x08 ? 40 : 38,
    scrollX: d016 & 7,
    scrollY: d011 & 7,
    bank,
    bankBase,
    screenAddress,
    ...(bmm
      ? { bitmapAddress: bankBase + (d018 & 0x08 ? 0x2000 : 0) }
      : { charsetAddress: bankBase + charOffset, charsetIsRom }),
    lowercase: (d018 & 0x02) !== 0,
    border: colour(r(0xd020)),
    background: [0xd021, 0xd022, 0xd023, 0xd024].map((a) => colour(r(a))),
    rasterIrqLine: r(0xd012) | ((d011 & 0x80) << 1),
    irqEnabled: bits(r(0xd01a)),
    irqPending: bits(r(0xd019)),
    sprites,
  };
}

/**
 * 1000 screen codes → 25 lines of text. Letters, digits and punctuation come out as
 * themselves; graphics characters as `·`; reversed characters as the plain character.
 */
export function screenText(codes: Uint8Array, lowercase: boolean): string[] {
  const lines: string[] = [];
  for (let row = 0; row < 25; row++) {
    let line = '';
    for (let col = 0; col < 40; col++) {
      const c = (codes[row * 40 + col] ?? 32) & 0x7f;
      let ch: string;
      if (c === 0) ch = '@';
      else if (c <= 26) ch = String.fromCharCode((lowercase ? 96 : 64) + c);
      else if (c === 27) ch = '[';
      else if (c === 28) ch = '£';
      else if (c === 29) ch = ']';
      else if (c === 30) ch = '↑';
      else if (c === 31) ch = '←';
      else if (c < 64) ch = String.fromCharCode(c);
      else if (lowercase && c >= 65 && c <= 90) ch = String.fromCharCode(c);
      else if (c === 64 || c === 67) ch = '─';
      else if (c === 93 || c === 66) ch = '│';
      else ch = '·';
      line += ch;
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
}
