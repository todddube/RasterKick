import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProjectFileError, detectProject, parseProjectFile, type DetectOptions } from '../src';

// These tests use POSIX-style fixture paths; Windows path handling is covered in toolchain.test.ts.
const describePosix = process.platform === 'win32' ? describe.skip : describe;

const R = '/ws';

function fs(files: Record<string, string>): NonNullable<DetectOptions['fs']> {
  return {
    exists: (p) => p in files,
    readText: (p) => {
      const t = files[p];
      if (t === undefined) throw new Error(`ENOENT ${p}`);
      return t;
    },
    listAsm: (d) =>
      Object.keys(files)
        .filter((f) => f.startsWith(`${d}/`) && !f.slice(d.length + 1).includes('/') && f.endsWith('.asm'))
        .map((f) => f.slice(d.length + 1)),
  };
}

describePosix('detectProject (C64-Projects conventions)', () => {
  it('main.asm wins in its directory', () => {
    const p = detectProject(join(R, 'spritemove/sprites.asm'), {
      workspaceRoot: R,
      fs: fs({ '/ws/spritemove/main.asm': '', '/ws/spritemove/sprites.asm': '' }),
    });
    expect(p).toMatchObject({
      dir: '/ws/spritemove',
      main: '/ws/spritemove/main.asm',
      mainReason: 'main.asm',
    });
  });

  it('<dirname>.asm is the main file (scroller/scroller.asm among data files)', () => {
    const p = detectProject('/ws/scroller/scroller_data.asm', {
      workspaceRoot: R,
      fs: fs({
        '/ws/scroller/scroller.asm': '',
        '/ws/scroller/scroller_data.asm': '',
        '/ws/scroller/arcade.asm': '',
      }),
    });
    expect(p).toMatchObject({ main: '/ws/scroller/scroller.asm', mainReason: 'dir-name', ambiguous: false });
  });

  it('a single .asm is the main file', () => {
    const p = detectProject('/ws/plasma/plasma2.asm', {
      workspaceRoot: R,
      fs: fs({ '/ws/plasma/plasma2.asm': '' }),
    });
    expect(p.mainReason).toBe('only-asm');
  });

  it('falls back to the active file and flags ambiguity (lesson11 step files)', () => {
    const p = detectProject('/ws/lesson11/step_2_.asm', {
      workspaceRoot: R,
      fs: fs({ '/ws/lesson11/step_1_.asm': '', '/ws/lesson11/step_2_.asm': '' }),
    });
    expect(p).toMatchObject({ main: '/ws/lesson11/step_2_.asm', mainReason: 'active-file', ambiguous: true });
  });

  it('the nearest rasterkick.json defines the project, even from a subdirectory', () => {
    const p = detectProject('/ws/game/src/player.asm', {
      workspaceRoot: R,
      fs: fs({
        '/ws/game/rasterkick.json': '{ "main": "src/game.asm", "video": "pal" }',
        '/ws/game/src/game.asm': '',
        '/ws/game/src/player.asm': '',
      }),
    });
    expect(p).toMatchObject({
      dir: '/ws/game',
      main: '/ws/game/src/game.asm',
      mainReason: 'project-file',
      configPath: '/ws/game/rasterkick.json',
    });
    expect(p.config?.video).toBe('pal');
  });

  it('does not look above the workspace root', () => {
    const p = detectProject('/ws/demo/a.asm', {
      workspaceRoot: R,
      fs: fs({ '/rasterkick.json': '{"main":"x.asm"}', '/ws/demo/a.asm': '' }),
    });
    expect(p.configPath).toBeUndefined();
  });
});

describe('parseProjectFile', () => {
  it('rejects bad JSON and bad types with the file name', () => {
    expect(() => parseProjectFile('{', '/p/rasterkick.json')).toThrow(ProjectFileError);
    expect(() => parseProjectFile('{"video":"secam"}', '/p/rasterkick.json')).toThrow(/video/);
    expect(() => parseProjectFile('{"libdirs":"inc"}', '/p/rasterkick.json')).toThrow(/libdirs/);
  });
  it('allows unknown keys (forward compatible)', () => {
    expect(parseProjectFile('{"main":"m.asm","futureKey":1}', 'x')).toMatchObject({ main: 'm.asm' });
  });
});
