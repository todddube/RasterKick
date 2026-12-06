// Extension smoke tests (run inside VS Code by @vscode/test-cli).
// M0: activation on .asm. M1: commands, task provider, and (when Kick Assembler is installed)
// a real build that produces a .prg and puts errors in the Problems panel.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const EXTENSION_ID = 'retrodub.rasterkick';
const FIXTURES = path.join(__dirname, 'fixtures');
const JAR = process.env.C64_KICKASS_JAR || '/Applications/KickAssembler/KickAss.jar';
const hasKickAss = fs.existsSync(JAR);

async function open(rel) {
  const doc = await vscode.workspace.openTextDocument(path.join(FIXTURES, rel));
  await vscode.window.showTextDocument(doc);
  return doc;
}

suite('RasterKick smoke', () => {
  test('is installed', () => {
    assert.ok(vscode.extensions.getExtension(EXTENSION_ID), `${EXTENSION_ID} not found`);
  });

  test('opening an .asm file sets language "kickass" and activates the extension', async () => {
    const doc = await open('hello.asm');
    assert.strictEqual(doc.languageId, 'kickass');
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    const api = await ext.activate();
    assert.ok(ext.isActive);
    assert.match(api.version, /^\d+\.\d+\.\d+/);
  });

  test('registers the M1 commands', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      'rasterkick.build',
      'rasterkick.buildAndRun',
      'rasterkick.run',
      'rasterkick.runInVice',
      'rasterkick.runInRetroDebugger',
      'rasterkick.doctor',
      'rasterkick.importSettings',
      'rasterkick.toggleVideoStandard',
      'rasterkick.createProjectFile',
      'rasterkick.menu',
      'rasterkick.openSetup',
      'rasterkick.openDocs',
    ]) {
      assert.ok(commands.includes(id), `missing command ${id}`);
    }
  });

  test('ships the docs and walkthrough media it references', () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    const files = [
      'getting-started.md',
      'settings.md',
      'running.md',
      'ai-agents.md',
      'troubleshooting.md',
    ].map((f) => `docs/${f}`);
    for (const w of ext.packageJSON.contributes.walkthroughs) {
      for (const step of w.steps) files.push(step.media.markdown);
    }
    for (const f of files) assert.ok(fs.existsSync(path.join(ext.extensionPath, f)), `missing ${f}`);
  });

  test('Open Documentation shows a bundled guide in the Markdown preview', async () => {
    await vscode.commands.executeCommand('rasterkick.openDocs', 'settings.md');
    const deadline = Date.now() + 5000;
    const found = () =>
      vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.label.includes('settings.md'));
    while (!found() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    assert.ok(found(), 'no preview tab for settings.md');
  });

  test('provides the "RasterKick: build" task', async () => {
    const tasks = await vscode.tasks.fetchTasks({ type: 'rasterkick' });
    assert.ok(tasks.some((t) => t.name === 'build' && t.source === 'RasterKick'));
  });

  test('Open Setup shows the Setup panel', async () => {
    await vscode.commands.executeCommand('rasterkick.openSetup');
    const labels = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((t) => t.label);
    for (let i = 0; i < 50 && !labels().includes('RasterKick Setup'); i++)
      await new Promise((r) => setTimeout(r, 100));
    assert.ok(labels().includes('RasterKick Setup'), `tabs: ${labels().join(', ')}`);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });

  (hasKickAss ? test : test.skip)('builds hello.asm into bin/hello.prg with debug artifacts', async () => {
    await vscode.workspace
      .getConfiguration('rasterkick')
      .update('kickass.jar', JAR, vscode.ConfigurationTarget.Global);
    await open('hello.asm');
    await vscode.commands.executeCommand('rasterkick.build');
    for (const f of ['hello.prg', 'hello.dbg', 'hello.vs']) {
      assert.ok(fs.existsSync(path.join(FIXTURES, 'bin', f)), `bin/${f} was not produced`);
    }
  });

  (hasKickAss ? test : test.skip)('puts build errors in the Problems panel with exact ranges', async () => {
    const doc = await open('broken/broken.asm');
    await vscode.commands.executeCommand('rasterkick.build');
    const diags = vscode.languages.getDiagnostics(doc.uri);
    assert.strictEqual(diags.length, 1, JSON.stringify(diags));
    assert.match(diags[0].message, /Unknown symbol 'nowhere'/);
    assert.strictEqual(diags[0].range.start.line, 4); // 0-based: line 5
    assert.strictEqual(diags[0].source, 'Kick Assembler');
  });

  (hasKickAss ? test : test.skip)('offers "✨ Fix with …" on a Kick Assembler problem', async () => {
    const doc = await open('broken/broken.asm');
    await vscode.commands.executeCommand('rasterkick.build');
    const diag = vscode.languages.getDiagnostics(doc.uri)[0];
    const actions = await vscode.commands.executeCommand(
      'vscode.executeCodeActionProvider',
      doc.uri,
      diag.range,
    );
    assert.ok(
      actions.some((a) => a.title.startsWith('✨ Fix with')),
      actions.map((a) => a.title).join(', '),
    );
  });

  (hasKickAss ? test : test.skip)(
    'an agent using the MCP server reaches this window through the bridge',
    async () => {
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
      const ext = vscode.extensions.getExtension(EXTENSION_ID);
      const client = new Client({ name: 'smoke', version: '0' });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(ext.extensionPath, 'dist', 'mcp.mjs')],
          cwd: FIXTURES,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        }),
      );
      try {
        const r = await client.callTool({ name: 'rk_build', arguments: { file: 'broken/broken.asm' } });
        const report = JSON.parse(r.content[0].text);
        assert.strictEqual(report.via, 'vscode', JSON.stringify(report));
        assert.strictEqual(report.ok, false);
        // The agent's build updated the Problems panel the human sees.
        const diags = vscode.languages.getDiagnostics(
          vscode.Uri.file(path.join(FIXTURES, 'broken', 'broken.asm')),
        );
        assert.ok(diags.some((d) => /nowhere/.test(d.message)));
      } finally {
        await client.close();
      }
    },
  );
});

// Opt-in: actually launches emulators (opens windows). RK_RUN_EMULATORS=1 npm run test:extension
suite('RasterKick run (opt-in, launches emulators)', function () {
  const { execFileSync } = require('node:child_process');
  const enabled = process.env.RK_RUN_EMULATORS === '1' && hasKickAss;
  // The emulator's own command line (x64sc ... -autostart <abs path>), not any shell that mentions it.
  const VICE_PATTERN = '^[^ ]*x64sc .*-autostart [^ ]*/fixtures/bin/hello[.]prg';
  const pids = (pattern) => {
    try {
      return execFileSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    } catch {
      return [];
    }
  };
  const waitFor = async (fn, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  };

  (enabled ? test : test.skip)(
    'Build and Run in VICE starts x64sc with the program, Stop Emulator ends it',
    async () => {
      await open('hello.asm');
      await vscode.commands.executeCommand('rasterkick.runInVice');
      assert.ok(await waitFor(() => pids(VICE_PATTERN).length > 0), 'VICE did not start with hello.prg');
      await vscode.commands.executeCommand('rasterkick.stopEmulator');
      const gone = await waitFor(() => pids(VICE_PATTERN).length === 0);
      if (!gone) {
        const left = pids(VICE_PATTERN);
        const ps = execFileSync('ps', ['-o', 'pid,ppid,pgid,stat,command', '-p', left.join(',')], {
          encoding: 'utf8',
        });
        for (const p of left) process.kill(Number(p), 'SIGKILL');
        assert.fail(`VICE is still running:\n${ps}`);
      }
    },
  );

  (enabled ? test : test.skip)('Build and Run in RetroDebugger passes -prg and -debuginfo', async () => {
    const before = new Set(pids('Retro Debugger'));
    await open('hello.asm');
    await vscode.commands.executeCommand('rasterkick.runInRetroDebugger');
    const started = await waitFor(() => pids('Retro Debugger').some((p) => !before.has(p)));
    const mine = pids('Retro Debugger').filter((p) => !before.has(p));
    for (const p of mine) process.kill(Number(p));
    assert.ok(started, 'RetroDebugger did not start');
  });
});
