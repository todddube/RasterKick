import { describe, expect, it } from 'vitest';
import { hardwareRegister, MNEMONIC_INFO, memoryArea, OPCODES, parseCatalog } from '../src';

describe('catalog', () => {
  it('reads constants, functions and directives from asminfo, skipping mnemonics', () => {
    const c = parseCatalog(
      [
        '### ASMINFO START ###',
        '[libraries]',
        'Math;constant;PI',
        'Math;function;atan2;2',
        '65xxMnemonics;constant;LDA',
        '[directives]',
        '.align;.align $100;Aligns the memory position; really.',
        '*;*=$1000;Sets the memory position.',
        '### ASMINFO END ###',
      ].join('\n'),
    );
    expect(c.constants).toEqual([{ library: 'Math', name: 'PI' }]);
    expect(c.functions).toEqual([{ library: 'Math', name: 'atan2', arity: 2 }]);
    expect(c.directives[0]).toEqual({
      name: '.align',
      example: '.align $100',
      description: 'Aligns the memory position; really.',
    });
    expect(c.directives).toHaveLength(2);
  });
});

describe('hardware registers', () => {
  it('names registers, including chip mirrors, and memory areas', () => {
    expect(hardwareRegister(0xd020)?.text).toBe('Border color');
    expect(hardwareRegister(0xd060)?.name).toBe('EXTCOL'); // VIC mirror
    expect(hardwareRegister(0xd418)?.name).toBe('SIGVOL');
    expect(hardwareRegister(0xdd00)?.chip).toBe('CIA 2');
    expect(memoryArea(0x0400)).toMatch(/screen/);
  });

  it('describes every mnemonic in the opcode table', () => {
    for (const op of OPCODES) expect(MNEMONIC_INFO[op.mnemonic], op.mnemonic).toBeDefined();
  });
});
