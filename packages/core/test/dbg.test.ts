import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DebugDumpParseError, SourceMap, parseAddress, parseDebugDump } from '../src';

// Golden file: real KickAss 5.25 -debugdump output of fixtures/kickass-5.25/main.asm
const fixture = readFileSync(
  fileURLToPath(new URL('./fixtures/kickass-5.25/main.dbg', import.meta.url)),
  'utf8',
);
const MAIN = '/path/to/project/main.asm';

describe('parseAddress', () => {
  it('accepts $hex, 0xhex and decimal', () => {
    expect(parseAddress('$080e')).toBe(0x080e);
    expect(parseAddress('0xD020')).toBe(0xd020);
    expect(parseAddress('4096')).toBe(4096);
  });
  it('rejects garbage', () => {
    expect(() => parseAddress('$zz')).toThrow(DebugDumpParseError);
  });
});

describe('parseDebugDump (KickAss 5.25 golden file)', () => {
  const info = parseDebugDump(fixture);

  it('reads version and sources, flagging jar-internal files', () => {
    expect(info.version).toBe('1.0');
    expect(info.sources).toEqual([
      { index: 0, path: 'KickAss.jar:/include/autoinclude.asm', inJar: true },
      { index: 1, path: MAIN, inJar: false },
    ]);
  });

  it('reads segments, including the 1541 drive segment with dest', () => {
    expect(info.segments.map((s) => [s.name, s.dest])).toEqual([
      ['Default', ''],
      ['Drive', 'DISKDRIVE'],
    ]);
    const basicEnd = info.segments[0]?.blocks.find((b) => b.name === 'Basic End');
    expect(basicEnd?.ranges[0]).toMatchObject({
      start: 0x080e,
      end: 0x080f,
      line1: 4,
      col1: 5,
      line2: 4,
      col2: 7,
      segment: 'Default',
      block: 'Basic End',
    });
    expect(basicEnd?.ranges[0]?.source.path).toBe(MAIN);
  });

  it('parses 8-column label rows by position despite the 10-column header', () => {
    const loop = info.labels.find((l) => l.name === 'loop');
    expect(loop).toMatchObject({ segment: 'Default', address: 0x0816 });
    expect(loop?.span).toMatchObject({ line1: 7, col1: 1, line2: 7, col2: 5 });
    expect(loop?.span?.source.path).toBe(MAIN);
    // label from the autoinclude inside the jar
    expect(info.labels.find((l) => l.name === 'upstartEnd')?.span?.source.inJar).toBe(true);
  });

  it('also accepts the documented 10-column label shape', () => {
    const tenCols = fixture.replace('Default,$0816,loop,1,7,1,7,5', 'Default,$0816,loop,0,0,1,7,1,7,5');
    const loop = parseDebugDump(tenCols).labels.find((l) => l.name === 'loop');
    expect(loop?.span).toMatchObject({ line1: 7, col1: 1, line2: 7, col2: 5 });
  });

  it('reads .break and .watch directives', () => {
    expect(info.breakpoints).toEqual([{ segment: 'Default', address: 0x0819, argument: '' }]);
    expect(info.watchpoints).toEqual([
      { segment: 'Default', address1: 0xd021, address2: undefined, argument: '' },
    ]);
  });

  it('resolves file indices through <Sources> (indices change between builds)', () => {
    // Swap the indices as KickAss sometimes does; spans must still point at the right files.
    const swapped = fixture
      .replace('0,KickAss.jar:/include/autoinclude.asm', '1,KickAss.jar:/include/autoinclude.asm')
      .replace(`1,${MAIN}`, `0,${MAIN}`)
      .replace('Default,$0816,loop,1,7,1,7,5', 'Default,$0816,loop,0,7,1,7,5');
    const loop = parseDebugDump(swapped).labels.find((l) => l.name === 'loop');
    expect(loop?.span?.source.path).toBe(MAIN);
  });

  it('rejects input that is not a debug dump', () => {
    expect(() => parseDebugDump('<html></html>')).toThrow(DebugDumpParseError);
  });
});

describe('SourceMap', () => {
  const map = new SourceMap(parseDebugDump(fixture));

  it('maps an address inside a multi-byte statement to its source line', () => {
    const r = map.findByAddress(0x0817); // inside $0816-$0818 (inc BORDER at line 7)
    expect(r?.source.path).toBe(MAIN);
    expect(r?.line1).toBe(7);
  });

  it('keeps C64 and drive segments apart', () => {
    expect(map.findByAddress(0x0500, 'Drive')?.line1).toBe(16);
    expect(map.findByAddress(0x0500, 'Default')).toBeUndefined();
  });

  it('returns undefined for unmapped addresses', () => {
    expect(map.findByAddress(0xc000)).toBeUndefined();
  });

  it('maps a source line to its address range (for gutter breakpoints)', () => {
    const ranges = map.findByLine(MAIN, 9); // jmp loop
    expect(ranges.map((r) => [r.start, r.end])).toEqual([[0x0819, 0x081b]]);
  });

  it('looks up labels by name', () => {
    expect(map.label('sub')?.address).toBe(0x081c);
  });
});
