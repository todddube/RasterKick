/**
 * RasterKick Setup panel UI (runs inside the webview). Renders the state the extension sends
 * and posts edits back; it never touches settings itself. Components: @vscode-elements/elements.
 */
import '@vscode-elements/elements/dist/bundled.js';
import type { FromWebview, SetupState, ToolRow, ToWebview } from '../setup/protocol';

import { mountBanner } from './banner';

declare function acquireVsCodeApi(): { postMessage(msg: FromWebview): void };
const vscode = acquireVsCodeApi();
const app = document.getElementById('app') as HTMLElement;
let state: SetupState | undefined;

const OS_LABEL = { osx: 'macOS', windows: 'Windows', linux: 'Linux' } as const;
const SOURCE_LABEL: Record<string, string> = {
  setting: 'from settings',
  env: 'from environment variable',
  'shared-config': 'from c64-agent-kit config',
  path: 'found on PATH',
  search: 'auto-detected',
};

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function post(msg: FromWebview): void {
  vscode.postMessage(msg);
}

// ── rendering ───────────────────────────────────────────────────────────────────────────

function overrideDot(key: string): string {
  return state?.workspaceOverrides.includes(key)
    ? '<span class="ws-dot" title="Set in this workspace (overrides your user setting)">●</span>'
    : '';
}

function statusBadge(t: ToolRow): string {
  const c = t.current;
  if (!c)
    return `<span class="status ${t.required ? 'bad' : 'off'}"><vscode-icon name="${t.required ? 'error' : 'circle-slash'}"></vscode-icon> not found</span>`;
  if (c.probing)
    return '<span class="status"><vscode-icon name="loading" spin></vscode-icon> checking…</span>';
  if (c.problem)
    return `<span class="status warn"><vscode-icon name="warning"></vscode-icon> ${esc(c.problem)}</span>`;
  if (c.quarantined)
    return '<span class="status warn"><vscode-icon name="warning"></vscode-icon> quarantined by macOS</span>';
  return `<span class="status ok"><vscode-icon name="pass-filled"></vscode-icon> ${esc(c.version ?? 'ok')}${c.flavour === 'mcp-fork' ? ' · MCP build' : ''}</span>`;
}

function toolCard(t: ToolRow, os: SetupState['os']): string {
  const mine = t.values[os] ?? '';
  const others = (['osx', 'windows', 'linux'] as const).filter((o) => o !== os);
  const alternatives = t.alternatives.length
    ? `<div class="row"><vscode-label>Also found</vscode-label>
         <vscode-single-select data-action="useCandidate" data-tool="${t.key}">
           <vscode-option value="" selected>${t.alternatives.length} other install${t.alternatives.length > 1 ? 's' : ''}: pick one to use it</vscode-option>
           ${t.alternatives.map((a) => `<vscode-option value="${esc(a.path)}">${esc(a.path)} (${esc(SOURCE_LABEL[a.source])})</vscode-option>`).join('')}
         </vscode-single-select></div>`
    : '';
  const quarantine =
    t.current?.quarantined && os === 'osx'
      ? `<p class="hint warn">macOS Gatekeeper blocks this app until it is opened once. Right-click it in Finder → Open, or run
           <code>xattr -dr com.apple.quarantine "${esc(t.current.path.replace(/\.app\/.*$/, '.app'))}"</code></p>`
      : '';
  const mcp =
    t.current?.flavour === 'mcp-fork'
      ? '<p class="hint">This VICE build has an MCP server (<code>-mcpserver</code>, default port 6510, the same as <code>-remotemonitor</code>).</p>'
      : '';
  return `
  <section class="tool" id="tool-${t.key}">
    <header>
      <h3>${esc(t.label)}${overrideDot(t.setting)}</h3>
      ${statusBadge(t)}
    </header>
    <p class="muted">${esc(t.whatFor)}</p>
    <div class="path-row">
      <vscode-textfield data-id="path-${t.key}-${os}" data-path-tool="${t.key}" data-os="${os}" value="${esc(mine)}"
        placeholder="${esc(t.current ? `auto: ${t.current.path}` : 'not found: browse or type a path')}"></vscode-textfield>
      <vscode-button data-action="browse" data-tool="${t.key}" icon="folder-opened" secondary>Browse…</vscode-button>
      ${mine ? `<vscode-button data-action="resetTool" data-tool="${t.key}" icon="discard" secondary title="Clear the setting and auto-detect">Auto</vscode-button>` : ''}
    </div>
    ${t.current ? `<p class="muted small">Using <code>${esc(t.current.path)}</code> (${esc(SOURCE_LABEL[t.current.source])})</p>` : ''}
    ${alternatives}${quarantine}${mcp}
    <vscode-collapsible heading="Paths on other machines" class="other-os">
      <div class="collapsible-body">
        ${others
          .map(
            (o) => `<div class="row"><vscode-label>${OS_LABEL[o]}</vscode-label>
              <vscode-textfield data-id="path-${t.key}-${o}" data-path-tool="${t.key}" data-os="${o}" value="${esc(t.values[o] ?? '')}" placeholder="not set"></vscode-textfield></div>`,
          )
          .join('')}
        <p class="muted small">Settings Sync shares these; each machine uses its own OS's path.</p>
      </div>
    </vscode-collapsible>
  </section>`;
}

function radios(key: string, options: [string, string][]): string {
  const v = String(state?.values[key] ?? '');
  return `<vscode-radio-group data-key="${key}" data-kind="string">${options
    .map(
      ([value, label]) =>
        `<vscode-radio name="${key}" value="${value}" ${v === value ? 'checked' : ''}>${esc(label)}</vscode-radio>`,
    )
    .join('')}</vscode-radio-group>`;
}

function select(key: string, options: [string, string][], kind: 'string' | 'number' = 'string'): string {
  const v = String(state?.values[key] ?? '');
  return `<vscode-single-select data-key="${key}" data-kind="${kind}">${options
    .map(
      ([value, label]) =>
        `<vscode-option value="${value}" ${v === value ? 'selected' : ''}>${esc(label)}</vscode-option>`,
    )
    .join('')}</vscode-single-select>`;
}

function check(key: string, label: string): string {
  return `<vscode-checkbox data-key="${key}" data-kind="bool" ${state?.values[key] ? 'checked' : ''}>${esc(label)}${overrideDot(key)}</vscode-checkbox>`;
}

function text(key: string, placeholder = '', kind: 'string' | 'number' = 'string'): string {
  return `<vscode-textfield data-id="f-${key}" data-key="${key}" data-kind="${kind}" value="${esc(state?.values[key] ?? '')}" placeholder="${esc(placeholder)}"></vscode-textfield>`;
}

function list(key: string, placeholder: string): string {
  const v = (state?.values[key] as string[] | undefined) ?? [];
  return `<vscode-textarea data-id="f-${key}" data-key="${key}" data-kind="list" rows="2" value="${esc(v.join('\n'))}" placeholder="${esc(placeholder)}"></vscode-textarea>`;
}

function field(label: string, key: string, control: string, hint = ''): string {
  return `<div class="field"><vscode-label>${esc(label)}${overrideDot(key)}</vscode-label>${control}${hint ? `<p class="muted small">${hint}</p>` : ''}</div>`;
}

function render(): void {
  if (!state) return;
  const s = state;
  const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.id;
  const live = s.values['retrodebugger.mode'] === 'live';
  app.innerHTML = `
  <header class="top">
    <h1><vscode-icon name="chip"></vscode-icon> RasterKick Setup</h1>
    <div class="toolbar">
      <vscode-button data-action="detect" icon="search">Auto-detect everything</vscode-button>
      <vscode-button data-action="command" data-id="rasterkick.importSettings" icon="cloud-download" secondary>Import from other C64 extensions</vscode-button>
      <vscode-button data-action="command" data-id="rasterkick.doctor" icon="pulse" secondary>Doctor</vscode-button>
      <vscode-button data-action="command" data-id="workbench.action.openSettings" data-args='["@ext:retrodub.rasterkick"]' icon="json" secondary>All settings</vscode-button>
      <vscode-button data-action="command" data-id="rasterkick.openDocs" data-args='["settings.md"]' icon="book" secondary>Settings guide</vscode-button>
    </div>
    <div class="scope">
      <span class="muted">Save changes to:</span>
      <vscode-radio-group data-action="scope">
        <vscode-radio name="scope" value="user" ${s.scope === 'user' ? 'checked' : ''}>User (all projects)</vscode-radio>
        <vscode-radio name="scope" value="workspace" ${s.scope === 'workspace' ? 'checked' : ''} ${s.hasWorkspace ? '' : 'disabled'}>This workspace</vscode-radio>
      </vscode-radio-group>
      <span class="muted small"><span class="ws-dot">●</span> = set in this workspace</span>
    </div>
  </header>

  <h2>Toolchain</h2>
  <div class="tools">${s.tools.map((t) => toolCard(t, s.os)).join('')}</div>
  <p class="muted small">Auto-detection also reads <code>${esc(s.sharedConfigPath)}</code> (shared with c64-agent-kit's c64.py) and <code>C64_*</code> environment variables.</p>

  <h2>Run &amp; Debug</h2>
  <div class="cards">
    <section class="card">
      <h3>Everyday</h3>
      ${field(
        'Run (Ctrl+F5) uses',
        'run.target',
        radios('run.target', [
          ['vice', 'VICE'],
          ['retrodebugger', 'RetroDebugger'],
          ['ultimate', 'Ultimate (real C64)'],
          ['custom', 'Custom command'],
        ]),
      )}
      ${field(
        'Video standard',
        'video.standard',
        radios('video.standard', [
          ['ntsc', 'NTSC (17095 cycles/frame)'],
          ['pal', 'PAL (19656)'],
        ]),
        "A project's <code>rasterkick.json</code> can override this.",
      )}
      ${field(
        'Debug (F5) backend',
        'debug.backend',
        radios('debug.backend', [
          ['vice', 'VICE'],
          ['retrodebugger', 'RetroDebugger'],
        ]),
        'F5 debugs in VICE; debugging in RetroDebugger arrives in M3.',
      )}
    </section>

    <section class="card">
      <h3>VICE</h3>
      ${field(
        'Load the program by',
        'vice.autostartMode',
        select('vice.autostartMode', [
          ['inject', 'Injecting it into memory (fastest)'],
          ['virtualfs', 'Virtual file system'],
          ['disk', 'Disk image'],
        ]),
      )}
      ${field(
        'On a CPU JAM',
        'vice.jamAction',
        select(
          'vice.jamAction',
          [
            ['2', 'Open the monitor'],
            ['1', 'Continue'],
            ['0', 'Ask'],
            ['3', 'Reset'],
            ['4', 'Power cycle'],
            ['5', 'Quit'],
          ],
          'number',
        ),
      )}
      ${check('vice.warpOnLoad', 'Warp while loading')}
      ${check('vice.loadLabels', 'Load my labels into the monitor')}
      ${check('vice.replaceRunning', 'Close the previous run before starting again')}
      ${field('Extra arguments (one per line)', 'vice.args', list('vice.args', '-silent'))}
    </section>

    <section class="card">
      <h3>RetroDebugger</h3>
      ${field(
        'Mode',
        'retrodebugger.mode',
        radios('retrodebugger.mode', [
          ['launchOnly', 'Launch / reload, debug in RetroDebugger'],
          ['live', 'Live in VS Code (M3)'],
        ]),
      )}
      ${live ? '<p class="hint">Live mode arrives in M3; until then RasterKick launches in launch-only mode.</p>' : ''}
      ${field(
        'Machine',
        'retrodebugger.machine',
        select('retrodebugger.machine', [
          ['c64', 'Emulated C64 (VICE core)'],
          ['c64u', 'Real C64 Ultimate'],
        ]),
      )}
      ${field(
        'Start the program',
        'retrodebugger.start',
        select('retrodebugger.start', [
          ['autojmp', 'Follow the BASIC SYS line'],
          ['alwaysjmp', 'Jump to the load address'],
          ['jmp', 'Jump to an address or label…'],
          ['none', 'Do not start'],
        ]),
      )}
      ${s.values['retrodebugger.start'] === 'jmp' ? field('Address or label', 'retrodebugger.jmpAddress', text('retrodebugger.jmpAddress', '$0810 or start')) : ''}
      ${field('Wait before loading (ms)', 'retrodebugger.wait', text('retrodebugger.wait', '500', 'number'))}
      ${check('retrodebugger.usePass', 'Reload into the running RetroDebugger (-pass)')}
      ${check('retrodebugger.loadDebugInfo', 'Source view from the .dbg file')}
      ${check('retrodebugger.loadSymbols', 'Load labels')}
      ${check('retrodebugger.syncBreakpoints', 'Send my breakpoints (gutter + .break)')}
      ${check('retrodebugger.unpause', 'Start running immediately')}
      ${field('Layouts file', 'retrodebugger.layoutsFile', text('retrodebugger.layoutsFile', '${workspaceFolder}/.rasterkick/rd-layouts.dat'), 'Keep your RetroDebugger workspace layout with the project.')}
      ${field('Extra arguments (one per line)', 'retrodebugger.args', list('retrodebugger.args', '-ntsc'))}
    </section>

    <section class="card">
      <h3>Build</h3>
      ${field('Output directory', 'build.outDir', text('build.outDir', 'bin'), 'Relative to the project. RasterKick never empties it.')}
      ${field(
        'Debug files (.dbg, .vs)',
        'build.debugArtifacts',
        radios('build.debugArtifacts', [
          ['always', 'Always'],
          ['never', 'Never'],
        ]),
      )}
      ${field('Library directories (one per line)', 'kickass.libdirs', list('kickass.libdirs', '../C64-Standards/include'))}
      ${field('Defines (one per line)', 'kickass.defines', list('kickass.defines', 'DEBUG'))}
      ${field('Extra Kick Assembler arguments', 'kickass.args', list('kickass.args', '-warningsoff'))}
      ${field('Custom run command arguments', 'custom.args', list('custom.args', '${prg}'), 'Variables: <code>${prg}</code> <code>${dbg}</code> <code>${vs}</code> <code>${projectDir}</code> <code>${video}</code>')}
    </section>
    <section class="card">
      <h3>Ultimate II+ / Ultimate 64</h3>
      ${field('Address', 'ultimate.host', text('ultimate.host', 'c64u.local or 192.168.1.64'), 'Firmware 3.11 or later. Hostnames ending in .local need firmware 3.12.')}
      ${check('ultimate.runAfterUpload', 'Run the program after sending it')}
      <div class="toolbar">
        <vscode-button data-action="command" data-id="rasterkick.chooseUltimate" icon="search" secondary>Find on network</vscode-button>
        <vscode-button data-action="command" data-id="rasterkick.testUltimate" icon="plug" secondary>Test</vscode-button>
        <vscode-button data-action="command" data-id="rasterkick.setUltimatePassword" icon="key" secondary>Password…</vscode-button>
      </div>
    </section>
  </div>`;
  if (focusedId) (app.querySelector(`[data-id="${CSS.escape(focusedId)}"]`) as HTMLElement | null)?.focus();
}

// ── events ──────────────────────────────────────────────────────────────────────────────

function valueOf(el: HTMLElement & { value?: string; checked?: boolean }, kind: string): unknown {
  if (kind === 'bool') return Boolean(el.checked);
  if (kind === 'number') {
    const n = Number(el.value);
    return Number.isFinite(n) ? n : undefined;
  }
  if (kind === 'list') {
    return String(el.value ?? '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return el.value ?? '';
}

// Capture phase: vscode-textfield / -textarea / -single-select dispatch `change` without
// `bubbles`, so a bubbling listener on #app would never see their edits.
app.addEventListener(
  'change',
  (ev) => {
    const target = ev.target as HTMLElement & { value?: string; checked?: boolean };
    // radio → its group carries data-key / data-action
    const holder =
      (target.closest('[data-key],[data-action],[data-path-tool]') as HTMLElement | null) ?? target;
    const { key, kind, action, tool, pathTool, os } = holder.dataset;
    const value = target.tagName === 'VSCODE-RADIO' ? target.value : (holder as typeof target).value;

    if (pathTool && os) {
      post({
        type: 'setPath',
        tool: pathTool as ToolRow['key'],
        os: os as SetupState['os'],
        value: String(value ?? ''),
      });
    } else if (action === 'scope') {
      post({ type: 'scope', scope: value === 'workspace' ? 'workspace' : 'user' });
    } else if (action === 'useCandidate' && tool && value) {
      post({ type: 'useCandidate', tool: tool as ToolRow['key'], path: String(value) });
    } else if (key) {
      const v =
        target.tagName === 'VSCODE-RADIO' ? value : valueOf(holder as typeof target, kind ?? 'string');
      post({ type: 'set', key, value: kind === 'number' && typeof v === 'string' ? Number(v) : v });
    }
  },
  true,
);

app.addEventListener('click', (ev) => {
  const button = (ev.target as HTMLElement).closest('vscode-button') as HTMLElement | null;
  if (!button) return;
  const { action, tool, id, args } = button.dataset;
  if (action === 'browse' && tool) post({ type: 'browse', tool: tool as ToolRow['key'] });
  else if (action === 'resetTool' && tool) post({ type: 'resetTool', tool: tool as ToolRow['key'] });
  else if (action === 'detect') post({ type: 'detect' });
  else if (action === 'command' && id)
    post({ type: 'command', id, args: args ? (JSON.parse(args) as unknown[]) : undefined });
});

window.addEventListener('message', (ev: MessageEvent<ToWebview>) => {
  if (ev.data?.type === 'state') {
    state = ev.data.state;
    render();
  }
});

const banner = document.getElementById('rk-banner') as HTMLCanvasElement | null;
if (banner) {
  document.body.classList.add('retro');
  mountBanner(banner, banner.dataset.subtitle ?? 'Setup');
}

post({ type: 'ready' });
