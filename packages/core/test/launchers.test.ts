import { describe, expect, it } from 'vitest';
import { expandTemplate, labelsOnly, renderRdBreakpoints, retroDebuggerArgs, viceArgs } from '../src';

const RD = '/Applications/RetroDebugger-v1.0.0/Retro Debugger.app/Contents/MacOS/Retro Debugger';

describe('viceArgs', () => {
  it('NTSC inject autostart with labels, prg last', () => {
    expect(
      viceArgs({
        x64sc: '/v/bin/x64sc',
        prg: '/p/bin/main.prg',
        video: 'ntsc',
        autostartMode: 'inject',
        warpOnLoad: true,
        jamAction: 2,
        monCommands: '/p/bin/main.labels.vs',
        extraArgs: ['-silent'],
      }),
    ).toEqual([
      '-ntsc',
      '-autostartprgmode',
      '1',
      '-autostart-warp',
      '-jamaction',
      '2',
      '-moncommands',
      '/p/bin/main.labels.vs',
      '-silent',
      '-autostart',
      '/p/bin/main.prg',
    ]);
  });
});

describe('labelsOnly', () => {
  it('drops break/watch lines from a KickAss .vs file', () => {
    expect(labelsOnly('al C:81c .sub\nbreak 819 \nwatch d021\nal C:816 .loop')).toBe(
      'al C:81c .sub\nal C:816 .loop\n',
    );
  });
});

describe('retroDebuggerArgs', () => {
  it('launch-only mode with -pass, debug info and a path with spaces as one argument', () => {
    const args = retroDebuggerArgs({
      exe: RD,
      prg: '/p/bin/main.prg',
      debugInfo: '/p/bin/main.dbg',
      symbols: '/p/bin/main.vs',
      breakpointsFile: '/p/.rasterkick/breakpoints.txt',
      layoutsFile: '/p/.rasterkick/rd layouts.dat',
      machine: 'c64',
      usePass: true,
      waitMs: 500,
      start: 'autojmp',
      unpause: true,
    });
    expect(args).toEqual([
      '-pass',
      '-c64',
      '-wait',
      '500',
      '-prg',
      '/p/bin/main.prg',
      '-debuginfo',
      '/p/bin/main.dbg',
      '-symbols',
      '/p/bin/main.vs',
      '-breakpoints',
      '/p/.rasterkick/breakpoints.txt',
      '--layouts-file',
      '/p/.rasterkick/rd layouts.dat',
      '-autojmp',
      '-unpause',
    ]);
  });

  it('C64 Ultimate backend and explicit jump address', () => {
    const args = retroDebuggerArgs({
      exe: RD,
      prg: '/p/x.prg',
      machine: 'c64u',
      usePass: false,
      waitMs: 0,
      start: 'jmp',
      jmpAddress: 0x0810,
      unpause: false,
    });
    expect(args).toEqual(['-c64u', '-prg', '/p/x.prg', '-jmp', '$0810']);
  });
});

describe('renderRdBreakpoints', () => {
  it('uses the documented format and drops duplicates', () => {
    expect(
      renderRdBreakpoints([
        { kind: 'pc', address: 0x0819 },
        { kind: 'pc', address: 0x0819 },
        { kind: 'raster', line: 0x32 },
        { kind: 'mem', address: 0xd018, op: '<=', value: 0xff },
      ]),
    ).toBe('break 0819\nbreakraster 32\nbreakmem D018<=FF\n');
  });
});

describe('expandTemplate', () => {
  it('replaces known variables and keeps unknown ones', () => {
    expect(
      expandTemplate(['-prg', '${prg}', '--x=${video}', '${nope}'], {
        prg: '/p/a.prg',
        projectDir: '/p',
        video: 'pal',
      }),
    ).toEqual(['-prg', '/p/a.prg', '--x=pal', '${nope}']);
  });
});
