import { describe, expect, it } from 'vitest';
import {
  envVarFor,
  expandPattern,
  findCandidates,
  normalizeToolPath,
  parseJavaVersion,
  parseKickAssVersion,
  parsePlistVersion,
  parseRetroDebuggerVersion,
  pathStyle,
  resolvePerOs,
  setPerOs,
  sharedConfigPath,
  viceFlavour,
  type DiscoverContext,
} from '../src';
import { fakeFs } from './fakefs';

const RD = '/Applications/RetroDebugger-v1.0.0/Retro Debugger.app/Contents/MacOS/Retro Debugger';

// The owner's Mac, as audited in research/01.
const macFiles = [
  '/usr/bin/java',
  '/Applications/KickAssembler/KickAss.jar',
  '/Applications/vice-arm64-gtk3/bin/x64sc',
  '/Applications/vice-arm64-gtk3/bin/c1541',
  '/Applications/vice-arm64-gtk3/VICE.app/Contents/MacOS/VICE',
  '/Applications/vice-arm64-gtk3-3.10/bin/x64sc',
  '/Applications/vice-arm64-gtk3-3.10/bin/c1541',
  RD,
];

function macCtx(overrides: Partial<DiscoverContext> = {}): DiscoverContext {
  return {
    platform: 'darwin',
    env: { PATH: '/usr/bin:/bin' },
    home: '/Users/me',
    fs: fakeFs(macFiles),
    settings: {},
    shared: {},
    ...overrides,
  };
}

describe('resolvePerOs', () => {
  it('returns plain values for every OS', () => {
    expect(resolvePerOs('/a', 'darwin')).toBe('/a');
    expect(resolvePerOs('/a', 'win32')).toBe('/a');
  });
  it('picks the slot for the current OS', () => {
    const v = { osx: '/Applications/x', windows: 'C:\\x' };
    expect(resolvePerOs(v, 'darwin')).toBe('/Applications/x');
    expect(resolvePerOs(v, 'win32')).toBe('C:\\x');
    expect(resolvePerOs(v, 'linux')).toBeUndefined();
  });
  it('treats empty strings as unset', () => {
    expect(resolvePerOs('', 'darwin')).toBeUndefined();
  });
});

describe('pathStyle', () => {
  it('recognises Windows and macOS paths from synced settings', () => {
    expect(pathStyle('C:\\C64\\GTKVICE\\bin\\x64sc.exe')).toBe('windows');
    expect(pathStyle('/Applications/KickAssembler/KickAss.jar')).toBe('osx');
    expect(pathStyle('/usr/bin/java')).toBeUndefined();
  });
});

describe('shared config (c64-agent-kit)', () => {
  it('uses the same path and env vars as c64.py', () => {
    expect(sharedConfigPath({ XDG_CONFIG_HOME: '/x' }, 'darwin')).toBe('/x/c64-agent-kit/config.json');
    expect(sharedConfigPath({ APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32')).toMatch(
      /c64-agent-kit[\\/]config\.json$/,
    );
    expect(envVarFor('kickass_jar')).toBe('C64_KICKASS_JAR');
  });
});

describe('expandPattern', () => {
  it('expands wildcards in reverse order like c64.py (newest-looking first)', () => {
    expect(expandPattern('/Applications/vice*/bin/x64sc', macCtx())).toEqual([
      '/Applications/vice-arm64-gtk3-3.10/bin/x64sc',
      '/Applications/vice-arm64-gtk3/bin/x64sc',
    ]);
  });
  it('handles Windows drive paths case-insensitively', () => {
    const ctx: DiscoverContext = {
      ...macCtx(),
      platform: 'win32',
      fs: fakeFs(['C:\\C64\\GTKVICE-3.10\\bin\\x64sc.exe'], 'win32'),
    };
    expect(expandPattern('C:\\C64\\gtkvice*\\bin\\x64sc.exe', ctx)).toEqual([
      'C:\\C64\\GTKVICE-3.10\\bin\\x64sc.exe',
    ]);
  });
});

describe('findCandidates', () => {
  it('finds every tool on the owner Mac', () => {
    const ctx = macCtx();
    expect(findCandidates('java', ctx)[0]).toEqual({ key: 'java', path: '/usr/bin/java', source: 'path' });
    expect(findCandidates('kickass_jar', ctx)[0]?.path).toBe('/Applications/KickAssembler/KickAss.jar');
    expect(findCandidates('x64sc', ctx).map((c) => c.path)).toEqual([
      '/Applications/vice-arm64-gtk3-3.10/bin/x64sc',
      '/Applications/vice-arm64-gtk3/bin/x64sc',
    ]);
    expect(findCandidates('retrodebugger', ctx)[0]?.path).toBe(RD);
    expect(findCandidates('exomizer', ctx)).toEqual([]);
  });

  it('applies precedence: setting > env > shared config > PATH > search', () => {
    const ctx = macCtx({
      settings: { x64sc: '/Applications/vice-arm64-gtk3/bin/x64sc' },
      env: { PATH: '/usr/bin', C64_X64SC: '/Applications/vice-arm64-gtk3-3.10/bin/x64sc' },
    });
    const found = findCandidates('x64sc', ctx);
    expect(found.map((c) => c.source)).toEqual(['setting', 'env']);
    expect(found[0]?.path).toBe('/Applications/vice-arm64-gtk3/bin/x64sc');
  });

  it('ignores configured paths that do not exist', () => {
    const ctx = macCtx({ settings: { kickass_jar: '/nope/KickAss.jar' } });
    expect(findCandidates('kickass_jar', ctx)[0]?.source).toBe('search');
  });

  it('uses JAVA_HOME', () => {
    const ctx = macCtx({
      env: { PATH: '', JAVA_HOME: '/jdk' },
      fs: fakeFs(['/jdk/bin/java']),
    });
    expect(findCandidates('java', ctx)[0]).toEqual({ key: 'java', path: '/jdk/bin/java', source: 'env' });
  });

  it('finds Windows installs in the owner C:\\C64 layout', () => {
    const ctx: DiscoverContext = {
      platform: 'win32',
      env: { PATH: '' },
      home: 'C:\\Users\\me',
      fs: fakeFs(
        [
          'C:\\C64\\KickAssembler\\KickAss.jar',
          'C:\\C64\\GTKVICE\\bin\\x64sc.exe',
          'C:\\C64\\RetroDebugger\\RetroDebugger.exe',
        ],
        'win32',
      ),
      settings: {},
      shared: {},
    };
    expect(findCandidates('kickass_jar', ctx)[0]?.path).toBe('C:\\C64\\KickAssembler\\KickAss.jar');
    expect(findCandidates('x64sc', ctx)[0]?.path).toBe('C:\\C64\\GTKVICE\\bin\\x64sc.exe');
    expect(findCandidates('retrodebugger', ctx)[0]?.path).toBe('C:\\C64\\RetroDebugger\\RetroDebugger.exe');
  });
});

describe('normalizeToolPath', () => {
  it('maps a picked VICE.app to the bin/ wrapper', () => {
    expect(normalizeToolPath('x64sc', '/Applications/vice-arm64-gtk3/VICE.app', macCtx())).toBe(
      '/Applications/vice-arm64-gtk3/bin/x64sc',
    );
  });
  it('maps a picked Retro Debugger.app to its executable', () => {
    expect(
      normalizeToolPath('retrodebugger', '/Applications/RetroDebugger-v1.0.0/Retro Debugger.app', macCtx()),
    ).toBe(RD);
  });
  it('leaves non-bundle paths alone', () => {
    expect(normalizeToolPath('java', '/usr/bin/java', macCtx())).toBe('/usr/bin/java');
  });
});

describe('version parsers', () => {
  it('parse real tool output', () => {
    expect(parseJavaVersion('java version "26.0.1" 2026-04-21')).toBe('26.0.1');
    expect(parseKickAssVersion('//         Kick Assembler v5.25 by Mads Nielsen')).toBe('5.25');
    expect(parseRetroDebuggerVersion('Retro Debugger v1.0.0 by Slajerek/Samar')).toBe('1.0.0');
    expect(parsePlistVersion('<key>CFBundleShortVersionString</key>\n\t<string>3.10</string>')).toBe('3.10');
  });
  it('tells the MCP VICE fork from stock VICE (spike S8)', () => {
    expect(viceFlavour('-binarymonitor\n-mcpserver\n\tEnable MCP server')).toBe('mcp-fork');
    expect(viceFlavour('-binarymonitor\n-remotemonitor')).toBe('stock');
  });
});

describe('setPerOs', () => {
  it('stores a plain string when only this OS is set', () => {
    expect(setPerOs(undefined, 'osx', '/Applications/x', 'osx')).toBe('/Applications/x');
  });
  it('keeps a synced Windows path in its own slot when setting the Mac one', () => {
    expect(
      setPerOs('C:\\C64\\GTKVICE\\bin\\x64sc.exe', 'osx', '/Applications/vice/bin/x64sc', 'osx'),
    ).toEqual({
      windows: 'C:\\C64\\GTKVICE\\bin\\x64sc.exe',
      osx: '/Applications/vice/bin/x64sc',
    });
  });
  it('edits another OS slot without touching this one', () => {
    expect(setPerOs('/usr/bin/java', 'windows', 'C:\\jdk\\bin\\java.exe', 'osx')).toEqual({
      osx: '/usr/bin/java',
      windows: 'C:\\jdk\\bin\\java.exe',
    });
  });
  it('clears a slot and collapses back to a string, then to undefined', () => {
    const both = { osx: '/a', windows: 'C:\\a' };
    expect(setPerOs(both, 'windows', '', 'osx')).toBe('/a');
    expect(setPerOs('/a', 'osx', ' ', 'osx')).toBeUndefined();
  });
});
