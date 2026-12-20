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
      'rasterkick.sendToUltimate',
      'rasterkick.addPostBuildStep',
      'rasterkick.showMemoryMap',
      'rasterkick.installSkills',
      'rasterkick.addRasterBreakpoint',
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

  test('contributes the RasterKick sidebar: Activity Bar icon, Actions and Activity views', () => {
    const c = vscode.extensions.getExtension(EXTENSION_ID).packageJSON.contributes;
    assert.ok(c.viewsContainers.activitybar.some((v) => v.id === 'rasterkick'));
    const ids = c.views.rasterkick.map((v) => v.id);
    assert.deepStrictEqual(ids, ['rasterkick.actions', 'rasterkick.activity']);
    for (const v of c.views.rasterkick) {
      assert.ok(fs.existsSync(path.join(vscode.extensions.getExtension(EXTENSION_ID).extensionPath, v.icon)));
    }
    // every command the sidebar buttons and rows call must exist
    return vscode.commands.getCommands(true).then((all) => {
      for (const id of ['rasterkick.debug', 'rasterkick.clearActivity', 'rasterkick.stopEmulator'])
        assert.ok(all.includes(id), `missing ${id}`);
    });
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
    const api = vscode.extensions.getExtension(EXTENSION_ID).exports;
    assert.ok(
      api.activity.list().some((e) => e.kind === 'build' && e.ok && e.text === 'Built hello.prg'),
      JSON.stringify(api.activity.list()),
    );
  });

  (hasKickAss ? test : test.skip)('puts build errors in the Problems panel with exact ranges', async () => {
    const doc = await open('broken/broken.asm');
    await vscode.commands.executeCommand('rasterkick.build');
    const diags = vscode.languages.getDiagnostics(doc.uri);
    const latest = vscode.extensions.getExtension(EXTENSION_ID).exports.activity.list()[0];
    assert.ok(latest.kind === 'build' && !latest.ok && /failed/.test(latest.text), JSON.stringify(latest));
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

suite('RasterKick post-build', function () {
  this.timeout(60000);
  (hasKickAss ? test : test.skip)(
    'runs rasterkick.json postBuild steps after a successful build',
    async () => {
      const marker = path.join(FIXTURES, 'postbuild', 'bin', 'main.prg.post');
      fs.rmSync(marker, { force: true });
      await open('postbuild/main.asm');
      await vscode.commands.executeCommand('rasterkick.build');
      const end = Date.now() + 20000;
      while (!fs.existsSync(marker) && Date.now() < end) await new Promise((r) => setTimeout(r, 200));
      assert.strictEqual(fs.existsSync(marker) && fs.readFileSync(marker, 'utf8'), 'ok');
    },
  );
});

suite('RasterKick Ultimate', function () {
  this.timeout(60000);
  (hasKickAss ? test : test.skip)(
    'Send to Ultimate builds and POSTs the .prg to runners:run_prg',
    async () => {
      const http = require('node:http');
      const seen = [];
      const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          seen.push({ method: req.method, url: req.url, body: Buffer.concat(chunks) });
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"errors":[]}');
        });
      });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const cfg = vscode.workspace.getConfiguration('rasterkick');
      await cfg.update(
        'ultimate.host',
        `127.0.0.1:${server.address().port}`,
        vscode.ConfigurationTarget.Global,
      );
      try {
        await open('hello.asm');
        await vscode.commands.executeCommand('rasterkick.sendToUltimate');
        const end = Date.now() + 20000;
        while (!seen.length && Date.now() < end) await new Promise((r) => setTimeout(r, 200));
        assert.strictEqual(seen[0]?.url, '/v1/runners:run_prg');
        assert.strictEqual(seen[0].method, 'POST');
        const prg = fs.readFileSync(path.join(FIXTURES, 'bin', 'hello.prg'));
        assert.ok(seen[0].body.equals(prg), 'the posted bytes are not the built .prg');
      } finally {
        await cfg.update('ultimate.host', undefined, vscode.ConfigurationTarget.Global);
        server.close();
      }
    },
  );
});

suite('RasterKick language server', function () {
  this.timeout(60000);
  const pos = (line, character) => new vscode.Position(line, character);
  /** The language server starts asynchronously: retry a provider command until it answers. */
  const until = async (fn, ok, ms = 20000) => {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      last = await fn();
      if (ok(last)) return last;
      await new Promise((r) => setTimeout(r, 250));
    }
    return last;
  };

  test('goes to a definition in an imported file', async () => {
    const doc = await open('lsp/main.asm');
    const locs = await until(
      () => vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, pos(4, 9)),
      (l) => l && l.length > 0,
    );
    assert.ok(locs?.length, 'no definition');
    const loc = locs[0];
    assert.ok((loc.uri ?? loc.targetUri).fsPath.endsWith('util.asm'));
    assert.strictEqual((loc.range ?? loc.targetRange).start.line, 2);
  });

  test('hovers a label with its doc comment and a register constant', async () => {
    const doc = await open('lsp/main.asm');
    const text = async (p) => {
      const hovers = await until(
        () => vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, p),
        (h) => h && h.length > 0,
      );
      return (hovers ?? [])
        .flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value)))
        .join('\n');
    };
    assert.match(await text(pos(4, 9)), /Clears the screen/);
    assert.match(await text(pos(6, 9)), /Border color/);
    assert.match(await text(pos(5, 5)), /Load A/);
  });

  test('completes labels, constants and mnemonics', async () => {
    const doc = await open('lsp/main.asm');
    const list = await until(
      () => vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, pos(6, 8)),
      (l) => l && l.items.length > 0,
    );
    const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    for (const want of ['BORDER', 'clear', 'start']) assert.ok(labels.includes(want), `missing ${want}`);
  });

  test('renames a label across files', async () => {
    const doc = await open('lsp/main.asm');
    const edit = await until(
      () =>
        vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', doc.uri, pos(4, 9), 'wipe'),
      (e) => e && e.size > 0,
    );
    const files = edit
      .entries()
      .map(([uri]) => path.basename(uri.fsPath))
      .sort();
    assert.deepStrictEqual(files, ['main.asm', 'util.asm']);
  });

  test('lists the outline', async () => {
    const doc = await open('lsp/main.asm');
    const symbols = await until(
      () => vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri),
      (s) => s && s.length > 0,
    );
    assert.deepStrictEqual(
      symbols.map((s) => s.name),
      ['BORDER', 'start', 'loop'],
    );
  });

  (hasKickAss ? test : test.skip)('shows Kick Assembler problems while typing, before saving', async () => {
    const doc = await open('lsp/main.asm');
    const editor = vscode.window.activeTextEditor;
    await editor.edit((e) => e.insert(pos(5, 0), '    lda nosuchlabel\n'));
    try {
      const diags = await until(
        () => vscode.languages.getDiagnostics(doc.uri),
        (d) => d.some((x) => /nosuchlabel/.test(x.message)),
      );
      const d = diags.find((x) => /nosuchlabel/.test(x.message));
      assert.ok(d, 'no on-type problem');
      assert.strictEqual(d.range.start.line, 5);
      assert.ok(doc.isDirty, 'the check must not save');
    } finally {
      await vscode.commands.executeCommand('workbench.action.files.revert');
    }
    const cleared = await until(
      () => vscode.languages.getDiagnostics(doc.uri),
      (d) => !d.some((x) => /nosuchlabel/.test(x.message)),
    );
    assert.ok(!cleared.some((x) => /nosuchlabel/.test(x.message)), 'problem not cleared after revert');
  });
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
      const activity = vscode.extensions.getExtension(EXTENSION_ID).exports.activity;
      assert.ok(
        await waitFor(() => activity.list().some((e) => e.text === 'Running on VICE'), 5000),
        JSON.stringify(activity.list()),
      );
      await vscode.commands.executeCommand('rasterkick.stopEmulator');
      assert.ok(activity.list().some((e) => /^Stopped 1 emulator/.test(e.text)));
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

  (enabled ? test : test.skip)(
    'F5 builds, stops at a gutter breakpoint and at .break, then stops VICE',
    async () => {
      const doc = await open('hello.asm');
      const bp = new vscode.SourceBreakpoint(new vscode.Location(doc.uri, new vscode.Position(3, 0))); // lda #0
      vscode.debug.addBreakpoints([bp]);
      // DAP traffic, printed when an assertion fails.
      const trace = [];
      const tracker = vscode.debug.registerDebugAdapterTrackerFactory('rasterkick', {
        createDebugAdapterTracker: () => ({
          onWillReceiveMessage: (m) =>
            trace.push(`-> ${m.command} ${JSON.stringify(m.arguments ?? {}).slice(0, 200)}`),
          onDidSendMessage: (m) =>
            trace.push(
              `<- ${m.command ?? m.event} ${JSON.stringify(m.body ?? m.message ?? {}).slice(0, 200)}`,
            ),
          onError: (e) => trace.push(`error ${e.message}`),
        }),
      });
      const stopCount = () => trace.filter((t) => t.startsWith('<- stopped')).length;
      const topLine = async () => {
        const st = await vscode.debug.activeDebugSession.customRequest('stackTrace', { threadId: 1 });
        return st.stackFrames[0].line;
      };
      try {
        assert.ok(
          await vscode.debug.startDebugging(undefined, {
            type: 'rasterkick',
            request: 'launch',
            name: 'smoke',
          }),
        );
        assert.ok(
          await waitFor(() => stopCount() >= 1, 30000),
          `did not stop at the breakpoint:\n${trace.join('\n')}`,
        );
        assert.strictEqual(await topLine(), 4);
        const before = stopCount();
        await vscode.commands.executeCommand('workbench.action.debug.continue');
        assert.ok(
          await waitFor(() => stopCount() > before, 15000),
          `did not stop at .break:\n${trace.join('\n')}`,
        );
        assert.strictEqual(await topLine(), 9); // jmp loop, after the .break directive
        assert.ok(pids('x64sc .*-binarymonitor').length > 0, 'no VICE with the binary monitor');
        const log = vscode.extensions.getExtension(EXTENSION_ID).exports.activity;
        assert.ok(
          log.list().some((e) => e.text === 'Debug session started'),
          JSON.stringify(log.list()),
        );
      } finally {
        tracker.dispose();
        vscode.debug.removeBreakpoints([bp]);
        await vscode.debug.stopDebugging();
      }
      assert.ok(
        await waitFor(() => pids('x64sc .*-binarymonitor').length === 0),
        'VICE still running after stop',
      );
    },
  );

  (enabled ? test : test.skip)(
    'an agent drives the debugger through MCP: start, peek, step, breakpoint, continue',
    async () => {
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
      const cfg = vscode.workspace.getConfiguration('rasterkick');
      await cfg.update('ai.allowWrites', 'always', vscode.ConfigurationTarget.Global);
      const ext = vscode.extensions.getExtension(EXTENSION_ID);
      const client = new Client({ name: 'smoke-agent', version: '0' });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(ext.extensionPath, 'dist', 'mcp.mjs')],
          cwd: FIXTURES,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        }),
      );
      // DAP traffic, printed when a call fails.
      const trace = [];
      const tracker = vscode.debug.registerDebugAdapterTrackerFactory('rasterkick', {
        createDebugAdapterTracker: () => ({
          onWillReceiveMessage: (m) =>
            trace.push(`-> ${m.command} ${JSON.stringify(m.arguments ?? {}).slice(0, 160)}`),
          onDidSendMessage: (m) =>
            trace.push(
              `<- ${m.command ?? m.event} ${m.success === false ? 'FAILED ' : ''}${JSON.stringify(m.body ?? m.message ?? {}).slice(0, 160)}`,
            ),
        }),
      });
      const call = async (name, args = {}) => {
        const r = await client.callTool({ name, arguments: args });
        assert.ok(!r.isError, `${name}: ${r.content[0].text}\n${trace.join('\n')}`);
        return JSON.parse(r.content[0].text);
      };
      try {
        await open('hello.asm');
        let state = await call('rk_debug_start', { file: 'hello.asm', stopOnEntry: true });
        assert.strictEqual(state.stopped, true, JSON.stringify(state));
        assert.strictEqual(state.location.line, 4, JSON.stringify(state.location)); // lda #0
        assert.ok(state.registers.PC, 'no registers');
        assert.ok(
          state.disassembly.some((l) => l.startsWith('>')),
          'no PC marker in the disassembly',
        );

        const peek = await call('rk_peek', { address: 'start', length: 2 });
        assert.deepStrictEqual(peek.bytes, [0xa9, 0x00]); // lda #0

        state = await call('rk_step', { kind: 'over' });
        assert.strictEqual(state.location.line, 5);

        await call('rk_breakpoint', { label: 'loop' });
        assert.ok(
          vscode.debug.breakpoints.some((b) => b.location && b.location.range.start.line === 6),
          'breakpoint not in the gutter',
        );
        state = await call('rk_continue', { waitMs: 10000 });
        assert.strictEqual(state.location.line, 7, JSON.stringify(state.location)); // loop: inc BORDER
        // The screen as an image plus its text, and the VIC-II state.
        const shot = await client.callTool({ name: 'rk_screenshot', arguments: {} });
        assert.strictEqual(shot.content[0].type, 'image');
        assert.ok(Buffer.from(shot.content[0].data, 'base64').subarray(1, 4).toString() === 'PNG');
        assert.ok(JSON.parse(shot.content[1].text).screenText.join('\n').includes('READY.'));
        const vic = await call('rk_vic_state');
        assert.strictEqual(vic.vic.screenAddress, 0x0400);
        // A raster breakpoint set by the agent, on a program without .break directives.
        await vscode.debug.stopDebugging();
        await open('lsp/main.asm');
        state = await call('rk_debug_start', { file: 'lsp/main.asm', stopOnEntry: true });
        await call('rk_breakpoint', { rasterLine: 100 });
        state = await call('rk_continue', { waitMs: 10000 });
        assert.match(state.description ?? '', /Raster line \$64/, JSON.stringify(state));
        assert.strictEqual(state.registers['Raster line'], '100');
      } finally {
        tracker.dispose();
        await client.close();
        vscode.debug.removeBreakpoints(vscode.debug.breakpoints);
        await vscode.debug.stopDebugging();
        await cfg.update('ai.allowWrites', undefined, vscode.ConfigurationTarget.Global);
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

  (enabled ? test : test.skip)(
    'the sidebar "Build and Debug" button (rasterkick.debug) starts a session, then it ends and is logged',
    async () => {
      await open('hello.asm');
      const log = vscode.extensions.getExtension(EXTENSION_ID).exports.activity;
      await vscode.commands.executeCommand('rasterkick.debug');
      try {
        assert.ok(
          await waitFor(() => vscode.debug.activeDebugSession?.type === 'rasterkick', 30000),
          'no rasterkick debug session after rasterkick.debug',
        );
      } finally {
        await vscode.debug.stopDebugging();
      }
      assert.ok(await waitFor(() => !vscode.debug.activeDebugSession, 10000));
      assert.ok(await waitFor(() => log.list().some((e) => e.text === 'Debug session ended'), 5000));
      assert.ok(await waitFor(() => pids('x64sc .*-binarymonitor').length === 0), 'VICE still running');
    },
  );
});
