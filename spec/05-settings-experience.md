# RasterKick: settings experience ("no JSON required")

> Goal: nobody should have to hand-edit a path in settings.json. Every path, port, backend and agent can be set **visually**, gets **checked live**, and can be **auto-detected**. The JSON stays the storage format underneath, so Settings Sync, workspace settings and dotfiles keep working.

## 1. Four ways in, one source of truth

| Entry point                                                                     | For                | Feel                                                                             |
| ------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------- |
| **Setup panel** (`RasterKick: Open Setup`, gear icon in the RasterKick sidebar) | full control       | a single-page webview with cards, live ✔/✘ checks, browse buttons                |
| **Status bar** `🕹 VICE · NTSC · Claude Code`                                    | everyday switching | click → quick pick: Backend ▸ / Video ▸ / Agent ▸ / Open Setup                   |
| **Walkthrough** (VS Code "Get Started" page)                                    | first run          | 5 steps: Detect tools → Pick emulator → Pick agent → Build sample → Debug sample |
| **Doctor** (`RasterKick: Doctor`)                                               | troubleshooting    | report + a **Fix** button per problem, each opening the right Setup card         |

Every one of these writes the normal `rasterkick.*` settings (or `rasterkick.json` for project facts), so changes made anywhere show up everywhere.

## 2. Setup panel layout

```
┌ RasterKick Setup ─────────────────────────────── Scope: [User ▾] [This workspace] ┐
│  [🔍 Auto-detect everything]   [⇪ Import from other C64 extensions]  macOS ▸ Win ▸ Linux │
├─ TOOLCHAIN ───────────────────────────────────────────────────────────────────────┤
│ Java            /usr/bin/java ▸ JDK 26.0.1                     ✔ ok   [Browse][↺] │
│ Kick Assembler  /Applications/KickAssembler/KickAss.jar        ✔ 5.25 [Browse][↺] │
│ VICE (x64sc)    /Applications/vice-arm64-gtk3/bin/x64sc        ✔ 3.10 [Browse][▾ 2 found] │
│ RetroDebugger   …/Retro Debugger.app/…/Retro Debugger          ⚠ quarantined [Fix] │
│ c1541 · petcat · exomizer                                      ✔ ✔ ✘ [Install hint] │
├─ RUN & DEBUG ────────────────────────────────────────────────────────────────────┤
│  Debug with:  ( ● VICE )  ( ○ RetroDebugger )       Video:  [ NTSC | PAL ]         │
│  ┌ VICE ───────────────────────┐  ┌ RetroDebugger ────────────────────────────┐   │
│  │ Monitor port  [auto]        │  │ Mode  ( ● Live in VS Code ○ Launch only ) │   │
│  │ Autostart     [inject ▾]    │  │ WebSocket  127.0.0.1:3563   ✘ off [Enable]│   │
│  │ Warp on load  [✓]           │  │ Machine  [C64 ▾]  Start [autojmp ▾]       │   │
│  │ Isolated config [✓]         │  │ Reuse window (-pass) [✓]  Wait [500] ms   │   │
│  │ Extra args  [+ chip editor] │  │ Layouts file [Browse]  Extra args [+]     │   │
│  │ [▶ Test launch]             │  │ [▶ Test launch]  [⚡ Test connection]      │   │
│  └─────────────────────────────┘  └───────────────────────────────────────────┘   │
├─ AI AGENT ───────────────────────────────────────────────────────────────────────┤
│  [Claude Code ✔] [Copilot ✔] [OpenCode ✔] [Codex ✘] [Gemini ✘] [Grok Build ✘] [Cline] │
│  Default: Claude Code   ·  MCP server: ● running (stdio)  [Configure for agents…] │
│  Writes by agents: [Ask each time ▾]  Companions: [ ] RetroDebugger [ ] vice-mcp [ ] c64bridge │
│  Skills: .claude ✔ .github ✔ .agents ✘ [Install]   AGENTS.md ✔ [Regenerate]       │
├─ ULTIMATE ───────────────────────────────────────────────────────────────────────┤
│  Host [192.168.1.64]  Transport [REST ▾]  Password [••••• set]  [⚡ Test] [Send sample] │
├─ PROJECT (rasterkick.json) ──────────────────────────────────────────────────────┤
│  Main [main.asm ▾]  Out [bin]  Libdirs [../C64-Standards/include ✕][+]           │
└──────────────────────────────────────────────────────────── [Open as JSON ↗] ────┘
```

### Behaviours

- **Live validation** as you type or pick: does the file exist, is it executable, what version (runs `java -version`, `KickAss.jar` banner, `x64sc -version`/binmon `85`, RD `-version`). The result shows ✔ / ⚠ / ✘ with a one-line reason.
- **Browse** opens a native file picker that understands macOS bundles: picking `Retro Debugger.app` or `VICE.app` resolves to the right inner executable or `bin/` wrapper automatically.
- **Drag and drop** a `.jar`, an `.app` or an `.exe` onto a row to set it.
- **"▾ N found"** lists every install that auto-detect found (e.g. both `vice-arm64-gtk3` and `vice-arm64-gtk3-3.10`) with versions, so the user picks one.
- **Per-OS tabs** (macOS / Windows / Linux) edit the `{osx, windows, linux}` path objects, so Windows paths synced from another machine never clobber the Mac's.
- **Scope switch:** User vs Workspace. Workspace overrides show a dot, with a "reset to user" action.
- **Chip editor** for extra args: each argument is a removable chip, with autocomplete from known VICE/RD flags and tooltips from `-help`.
- **Test buttons** really do it: launch the emulator with a 1-line test program, connect to the monitor/WS, show a ✔ and a screenshot thumbnail.
- **Enable** buttons for things outside VS Code (RD WebSocket server, macOS quarantine) show exactly what will change (a diff of `settings.hjson` or the `xattr` command) and require a confirm click. Nothing silent.
- **Secrets** (Ultimate password, BYO API keys) go only to SecretStorage. The field shows "set / not set".
- **Open as JSON** jumps to the setting in settings.json for power users. Undo works there too.
- The theme follows VS Code (light/dark/high-contrast), uses keyboard navigation throughout, and is screen-reader labelled.

## 3. Import from other C64 extensions

The owner's settings.json already holds config for 5 other extensions (research [01](../research/01-installed-toolchain-and-extensions.md)). **Import** reads the known keys and proposes a mapping in a preview table, and the user ticks what to take:

| From                                                                                                           | → RasterKick                                                 |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `kickass-c64.kickAssJar` / `kickassembler.assembler.jar` / `kickass-studio.kickAssJar` / `vs64.kickInstallDir` | `kickass.jar` (per-OS, based on path style)                  |
| `kickass-c64.javaBin` / `kickassembler.java.runtime` / `kickass-studio.javaBin`                                | `java.path`                                                  |
| `kickass-c64.viceBin` / `kickassembler.emulator.runtime` / `kickass-studio.viceBin`                            | `vice.path`                                                  |
| `kickassembler.emulator.options`                                                                               | `vice.args` (with `${kickassembler:…}` variables translated) |
| `kickass-c64.c64DebuggerBin` / `kickassembler.debugger.runtime`                                                | `retrodebugger.path`                                         |
| `kickass-c64.kickAssAdditionalClassPath`                                                                       | `kickass.classpath`                                          |

Windows-style paths (`C:\…`) go to the `windows` slot and macOS ones to `osx`. Afterwards it offers to **disable the conflicting extensions** for this workspace (not uninstall them).

## 4. Quick switches (no panel needed)

- Status bar items: `🕹 VICE` (click → VICE / RetroDebugger / Custom), `NTSC` (click toggles PAL), `✨ Claude Code` (click → agent list + "Open agent terminal").
- Commands with keybindings: `RasterKick: Switch Debug Backend` (⌥⌘D), `Toggle NTSC/PAL`, `Switch Agent`.
- `launch.json` IntelliSense: JSON schema with enums and descriptions, plus snippets "RasterKick: VICE", "RasterKick: RetroDebugger live", "RasterKick: Attach".
- `rasterkick.json` has a published JSON schema, with completions and hovers in the editor.

## 5. Implementation notes

- The webview is built with **`@vscode-elements/elements` 2.5.x** + `@vscode/codicons` (the Webview UI Toolkit is archived) and a small Lit app. It runs no remote code, with a strict CSP.
- The webview talks to the extension through a typed message channel. All validation and detection lives in `core/toolchain` (shared with Doctor and the CLI).
- Settings writes go through `workspace.getConfiguration().update(key, value, target)`, so they're undoable in the settings UI and synced normally.
- Milestones: status bar + quick picks + Doctor in **M1**; Setup panel (toolchain + run/debug cards) and Import in **M1–M2**; AI and Ultimate cards in **M3**; Walkthrough in **M4**.
