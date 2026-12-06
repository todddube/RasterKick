/**
 * C64 hardware registers and system addresses, for hovers on numbers and constants
 * (spec C6) and the debugger's Hardware view.
 */

export interface HardwareRegister {
  readonly address: number;
  readonly chip: 'CPU' | 'VIC-II' | 'SID' | 'CIA 1' | 'CIA 2' | 'KERNAL' | 'Vector';
  readonly name: string;
  readonly text: string;
}

const R = (
  address: number,
  chip: HardwareRegister['chip'],
  name: string,
  text: string,
): HardwareRegister => ({
  address,
  chip,
  name,
  text,
});

const vic: HardwareRegister[] = [];
for (let n = 0; n < 8; n++) {
  vic.push(R(0xd000 + n * 2, 'VIC-II', `M${n}X`, `Sprite ${n} X position (bits 0–7; bit 8 in $D010)`));
  vic.push(R(0xd001 + n * 2, 'VIC-II', `M${n}Y`, `Sprite ${n} Y position`));
}
vic.push(
  R(0xd010, 'VIC-II', 'MSIGX', 'Sprite X position bit 8, one bit per sprite'),
  R(
    0xd011,
    'VIC-II',
    'SCROLY',
    'Control 1: bit 7 raster bit 8, 6 extended color, 5 bitmap, 4 screen on, 3 25 rows, 0–2 Y scroll',
  ),
  R(0xd012, 'VIC-II', 'RASTER', 'Raster line (read), raster IRQ line (write); bit 8 in $D011'),
  R(0xd013, 'VIC-II', 'LPENX', 'Light pen X'),
  R(0xd014, 'VIC-II', 'LPENY', 'Light pen Y'),
  R(0xd015, 'VIC-II', 'SPENA', 'Sprite enable, one bit per sprite'),
  R(0xd016, 'VIC-II', 'SCROLX', 'Control 2: bit 4 multicolor, 3 40 columns, 0–2 X scroll'),
  R(0xd017, 'VIC-II', 'YXPAND', 'Sprite Y expand'),
  R(
    0xd018,
    'VIC-II',
    'VMCSB',
    'Memory setup: bits 4–7 screen (×$400), bits 1–3 charset (×$800) / bit 3 bitmap (×$2000)',
  ),
  R(
    0xd019,
    'VIC-II',
    'VICIRQ',
    'Interrupt status: bit 0 raster, 1 sprite-background, 2 sprite-sprite, 3 light pen. Write 1s to acknowledge',
  ),
  R(0xd01a, 'VIC-II', 'IRQMSK', 'Interrupt enable (same bits as $D019)'),
  R(0xd01b, 'VIC-II', 'SPBGPR', 'Sprite priority: 1 = behind the background'),
  R(0xd01c, 'VIC-II', 'SPMC', 'Sprite multicolor'),
  R(0xd01d, 'VIC-II', 'XXPAND', 'Sprite X expand'),
  R(0xd01e, 'VIC-II', 'SPSPCL', 'Sprite-sprite collisions (read clears)'),
  R(0xd01f, 'VIC-II', 'SPBGCL', 'Sprite-background collisions (read clears)'),
  R(0xd020, 'VIC-II', 'EXTCOL', 'Border color'),
  R(0xd021, 'VIC-II', 'BGCOL0', 'Background color 0'),
  R(0xd022, 'VIC-II', 'BGCOL1', 'Background color 1 (multicolor / extended color)'),
  R(0xd023, 'VIC-II', 'BGCOL2', 'Background color 2'),
  R(0xd024, 'VIC-II', 'BGCOL3', 'Background color 3'),
  R(0xd025, 'VIC-II', 'SPMC0', 'Sprite multicolor 0'),
  R(0xd026, 'VIC-II', 'SPMC1', 'Sprite multicolor 1'),
);
for (let n = 0; n < 8; n++) vic.push(R(0xd027 + n, 'VIC-II', `SP${n}COL`, `Sprite ${n} color`));

const sid: HardwareRegister[] = [];
for (let v = 0; v < 3; v++) {
  const b = 0xd400 + v * 7;
  const n = v + 1;
  sid.push(
    R(b, 'SID', `FRELO${n}`, `Voice ${n} frequency, low byte`),
    R(b + 1, 'SID', `FREHI${n}`, `Voice ${n} frequency, high byte`),
    R(b + 2, 'SID', `PWLO${n}`, `Voice ${n} pulse width, low byte`),
    R(b + 3, 'SID', `PWHI${n}`, `Voice ${n} pulse width, high nybble`),
    R(
      b + 4,
      'SID',
      `VCREG${n}`,
      `Voice ${n} control: 7 noise, 6 pulse, 5 saw, 4 triangle, 3 test, 2 ring, 1 sync, 0 gate`,
    ),
    R(b + 5, 'SID', `ATDCY${n}`, `Voice ${n} attack (high nybble) / decay (low)`),
    R(b + 6, 'SID', `SUREL${n}`, `Voice ${n} sustain (high nybble) / release (low)`),
  );
}
sid.push(
  R(0xd415, 'SID', 'CUTLO', 'Filter cutoff, low 3 bits'),
  R(0xd416, 'SID', 'CUTHI', 'Filter cutoff, high byte'),
  R(0xd417, 'SID', 'RESON', 'Filter resonance (high nybble), filter voices / external (low)'),
  R(0xd418, 'SID', 'SIGVOL', 'Volume (low nybble), filter mode (bits 4–6), voice 3 off (bit 7)'),
  R(0xd419, 'SID', 'POTX', 'Paddle X'),
  R(0xd41a, 'SID', 'POTY', 'Paddle Y'),
  R(0xd41b, 'SID', 'RANDOM', 'Voice 3 oscillator output (noise: a random number)'),
  R(0xd41c, 'SID', 'ENV3', 'Voice 3 envelope output'),
);

function cia(base: number, chip: 'CIA 1' | 'CIA 2', portA: string, portB: string): HardwareRegister[] {
  return [
    R(base, chip, chip === 'CIA 1' ? 'CIAPRA' : 'CI2PRA', portA),
    R(base + 1, chip, chip === 'CIA 1' ? 'CIAPRB' : 'CI2PRB', portB),
    R(base + 2, chip, 'DDRA', 'Data direction, port A'),
    R(base + 3, chip, 'DDRB', 'Data direction, port B'),
    R(base + 4, chip, 'TALO', 'Timer A, low byte'),
    R(base + 5, chip, 'TAHI', 'Timer A, high byte'),
    R(base + 6, chip, 'TBLO', 'Timer B, low byte'),
    R(base + 7, chip, 'TBHI', 'Timer B, high byte'),
    R(base + 8, chip, 'TOD10TH', 'Time of day, tenths'),
    R(base + 9, chip, 'TODSEC', 'Time of day, seconds (BCD)'),
    R(base + 10, chip, 'TODMIN', 'Time of day, minutes (BCD)'),
    R(base + 11, chip, 'TODHR', 'Time of day, hours (BCD)'),
    R(base + 12, chip, 'SDR', 'Serial data'),
    R(
      base + 13,
      chip,
      chip === 'CIA 1' ? 'CIAICR' : 'CI2ICR',
      `Interrupt control (read acknowledges; ${chip === 'CIA 1' ? 'IRQ' : 'NMI'}). Write $7F to disable all`,
    ),
    R(base + 14, chip, 'CIACRA', 'Control A (timer A)'),
    R(base + 15, chip, 'CIACRB', 'Control B (timer B)'),
  ];
}

const system: HardwareRegister[] = [
  R(0x0000, 'CPU', 'D6510', '6510 data direction register'),
  R(
    0x0001,
    'CPU',
    'R6510',
    'Memory configuration: bits 0–2 LORAM/HIRAM/CHAREN ($37 default, $35 = KERNAL+BASIC out, I/O in)',
  ),
  R(0x0314, 'Vector', 'CINV', 'IRQ vector (KERNAL), low byte'),
  R(0x0315, 'Vector', 'CINV+1', 'IRQ vector (KERNAL), high byte'),
  R(0x0318, 'Vector', 'NMINV', 'NMI vector (KERNAL), low byte'),
  R(0x0319, 'Vector', 'NMINV+1', 'NMI vector (KERNAL), high byte'),
  R(0xfffa, 'Vector', 'NMI', 'Hardware NMI vector, low byte'),
  R(0xfffb, 'Vector', 'NMI+1', 'Hardware NMI vector, high byte'),
  R(0xfffc, 'Vector', 'RESET', 'Hardware reset vector, low byte'),
  R(0xfffd, 'Vector', 'RESET+1', 'Hardware reset vector, high byte'),
  R(0xfffe, 'Vector', 'IRQ', 'Hardware IRQ/BRK vector, low byte'),
  R(0xffff, 'Vector', 'IRQ+1', 'Hardware IRQ/BRK vector, high byte'),
  R(0xea31, 'KERNAL', 'IRQ handler', 'Standard KERNAL IRQ handler (keyboard scan, clock)'),
  R(0xea81, 'KERNAL', 'IRQ exit', 'Restore registers and RTI'),
  R(0xffd2, 'KERNAL', 'CHROUT', 'Print the character in A'),
  R(0xffe4, 'KERNAL', 'GETIN', 'Get a character from the keyboard buffer into A'),
  R(0xe544, 'KERNAL', 'CLRSCR', 'Clear the screen'),
];

export const HARDWARE_REGISTERS: readonly HardwareRegister[] = [
  ...system,
  ...vic,
  ...sid,
  ...cia(
    0xdc00,
    'CIA 1',
    'Port A: keyboard column select / joystick 2',
    'Port B: keyboard row read / joystick 1',
  ),
  ...cia(
    0xdd00,
    'CIA 2',
    'Port A: bits 0–1 VIC bank (inverted: %11 = $0000), serial bus',
    'Port B: user port',
  ),
];

const byAddress = new Map(HARDWARE_REGISTERS.map((r) => [r.address, r]));

/** The register at `address`, including the chips' mirrors ($D040 → $D000, $D420 → $D400, $DC10 → $DC00). */
export function hardwareRegister(address: number): HardwareRegister | undefined {
  const exact = byAddress.get(address);
  if (exact) return exact;
  if (address >= 0xd000 && address <= 0xd3ff) return byAddress.get(0xd000 + (address & 0x3f));
  if (address >= 0xd400 && address <= 0xd7ff) return byAddress.get(0xd400 + (address & 0x1f));
  if (address >= 0xdc00 && address <= 0xdcff) return byAddress.get(0xdc00 + (address & 0x0f));
  if (address >= 0xdd00 && address <= 0xddff) return byAddress.get(0xdd00 + (address & 0x0f));
  return undefined;
}

/** Memory areas, for hovers on addresses with no register. */
export function memoryArea(address: number): string | undefined {
  if (address >= 0x0400 && address <= 0x07e7) return 'Default screen memory ($0400–$07E7)';
  if (address >= 0x07f8 && address <= 0x07ff) return 'Sprite pointers for the default screen';
  if (address >= 0xd800 && address <= 0xdbe7) return 'Color RAM ($D800–$DBE7, 4 bits per cell)';
  if (address >= 0xa000 && address <= 0xbfff) return 'BASIC ROM (or RAM under it)';
  if (address >= 0xe000 && address <= 0xffff) return 'KERNAL ROM (or RAM under it)';
  if (address >= 0x0100 && address <= 0x01ff) return '6510 stack';
  if (address <= 0x00ff) return 'Zero page';
  return undefined;
}
