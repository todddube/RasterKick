# Changelog

## 0.0.1 (unreleased)

### Sidebar and activity feed

- A **RasterKick** icon in the Activity Bar with two views. **Actions**: build, run, debug, project (main file, target, NTSC/PAL), tools, AI agent, setup and help. **Activity**: a live, newest-first feed of builds, emulator runs, debug sessions and agent tool calls, each row clickable, with a Stop row while something runs.
- New command **RasterKick: Build and Debug**.
- Tests: `npm run test:live` and `npm run test:e2e` cover build, run, F5 debug and the sidebar against real VICE and VS Code.

### Agent plugin and skills (M3)

- **Claude Code plugin** in this repository (`/plugin install rasterkick --marketplace todddube/RasterKick`): the `rk_*` MCP tools and the skills, validated with `claude plugin validate`.
- Skills: `rasterkick-workflows` (how to use the tools) and the c64-agent-kit skills, bundled.
- **RasterKick: Install Agent Skills / Plugin…**: the Claude Code plugin, or the skills copied into `.github/skills`, `.agents/skills` or `.claude/skills` for the other agents.

### Agent tools: run until, measure, type (M3)

- `rk_run_until`: run until a label/address, a raster line, text on the screen or N frames, then stop: the agent can run the program and check the result itself.
- `rk_measure`: CPU cycles between two labels with the NTSC/PAL frame share, measured on the running machine (RetroDebugger's cycle counter; VICE from the raster position, for spans under a frame).
- `rk_type`: type into the KERNAL keyboard buffer.

### Post-build steps and the memory map (M3)

- **Post-build steps** in `rasterkick.json` (`postBuild`) run after every successful build: exomizer, c1541, petcat or any program, no shell, with `${prg}`, `${name}`, `${outDir}`… **RasterKick: Add Post-Build Step…** has presets (pack with exomizer, make a .d64).
- **RasterKick: Show Memory Map**: the 64 KiB with the C64's areas and your blocks, overlaps, blocks in I/O/ROM, free RAM; click to go to the source; refreshes after each build.
- New guide: [Building](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/building.md).

### Debugging in RetroDebugger (M3)

- **F5 debugs in RetroDebugger** with `rasterkick.debug.backend: "retrodebugger"` (or `backend` in launch.json / `rasterkick.json`): breakpoints, stepping, native raster breakpoints, registers, memory, the C64 view, the agent debugger tools. Same launch configuration as VICE.
- RasterKick starts RetroDebugger with its WebSocket server on for that run, without changing its settings, or attaches to one that is already running. `rasterkick.retrodebugger.headless`.
- RetroDebugger has no breakpoint conditions and can only change PC; Step Out is emulated.

### Send to Ultimate (M3)

- **RasterKick: Send to Ultimate** builds and sends the program to an Ultimate II+ / Ultimate 64 (REST API, firmware 3.11+), which runs it. **Ultimate** is also a run target (Ctrl+F5).
- **Find on network** (the Ultimate's Ident service), **Test Ultimate Connection**, **Set Ultimate Password** (secret storage), an Ultimate card in the Setup panel. Settings `rasterkick.ultimate.host`, `rasterkick.ultimate.runAfterUpload`.
- Agents: `rk_deploy_ultimate`, which asks you every time.

### Debugger: raster breakpoints and the C64 view (M3)

- **Raster breakpoints** (D10): Breakpoints view → + → `raster $32`, or **RasterKick: Add Raster Breakpoint…**. Stops at the first instruction on that raster line every frame; Continue moves on to the next frame. No emulation slowdown. Function breakpoints on a label or address work too.
- **C64 view** in Run and Debug (E1, E2): the emulator screen at every stop, Capture / Live while running, Save PNG; the VIC-II state decoded (mode, bank, addresses, colours, raster IRQ, sprites).
- Agents: `rk_screenshot` (PNG image + the screen's text), `rk_vic_state`, and raster lines in `rk_breakpoint`.

### Examples

- `examples/raster-demo` (raster interrupt copper bars, a bouncing ball sprite built at assembly time, three files) and `examples/jam-demo` (a deliberate CPU JAM), with a guided tour in `examples/README.md`. A test keeps them assembling and fully resolved.

### Fixes

- A CPU JAM now stops the debugger as a crash (and offers ✨ Why did it crash?): with `-jamaction 2`, VICE 3.10 reports a JAM as an ordinary stop, so RasterKick checks for a KIL opcode at PC. Found by running the jam demo.

### Look

- New icon and README banner: pixel art in the C64 palette (copper-gradient logo, raster bars), RasterKick's own pixel font. Regenerate with `python3 art/make_art.py`.
- Colour themes **RasterKick C64** and **RasterKick Raster Night** (`art/make_themes.py` checks every token colour is ≥ 4.5:1).
- Setup panel: animated C64 boot-screen banner (still with reduced motion), raster-striped headings and cards. `rasterkick.ui.retro`.

### AI agents (M2)

- New MCP tools that work with or without VS Code: `rk_symbols` (definitions, qualified names, docs, addresses, references), `rk_memory_map` (blocks, overlaps, special areas, free RAM), `rk_hw_reference` (VIC-II/SID/CIA registers), `rk_explain_opcode` (modes, opcodes, cycles, flags). Reference resources `rasterkick://hardware/{vic-ii,sid,cia1,cia2,opcodes}`.
- Debugger tools that act on the session you see in VS Code: `rk_debug_state`, `rk_peek`, `rk_disassemble`, and (asking you first, `rasterkick.ai.allowWrites`) `rk_breakpoint` (shows in the gutter), `rk_step`, `rk_continue`, `rk_pause`, `rk_debug_start`.
- **✨ Why did it crash?** when the debugger stops on a CPU JAM; **✨ Explain Current State** in the debug toolbar.
- OpenCode, Codex CLI and Gemini CLI: **Connect an AI Agent** registers RasterKick with each (their own `mcp add`, or a previewed config entry), and they can receive ✨ prompts (`rasterkick.ai.agent`).

### Fixes

- Stopping a debug session from VS Code now ends it at once (the adapter answered `terminate` without the `terminated` event, so the session lingered until a second Stop).

### Language server (M2)

- **Problems while you type**: Kick Assembler checks the project with your unsaved changes (into a temporary folder; `bin/` untouched). `rasterkick.check.onType`, `rasterkick.check.delay`.
- **Go to definition, find references, rename** across `#import`s, aware of `{}` scopes, `.namespace`, `@root` names, macro/function parameters, `.for` variables and multi-labels (`!+`, `!-`). Rename refuses names already in use.
- **Outline**, breadcrumbs and workspace symbols; scoped labels nest.
- **Hover**: mnemonics with every addressing mode, opcode, size, cycles and flags; labels with doc comments and their address from the last build; constants and numbers with decimal/hex/binary and the VIC-II/SID/CIA register or memory area; directives and built-ins from your KickAss.jar.
- **Completion** of mnemonics, symbols in scope, members (`player.`), directives, preprocessor, built-ins; macro parameters as placeholders and signature help.
- New guide: [Editing](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/editing.md).

### Debugging in VICE (M2)

- **F5** builds the project and debugs it in VICE over the binary monitor. No launch.json needed.
- Breakpoints: gutter, conditional (VICE expressions such as `A == $10`, `RL == $80`), `.break` / `.watch` directives, data breakpoints on labels and addresses, and instruction breakpoints in the Disassembly view. Watchpoints arm at the program's `SYS` entry, so the KERNAL's boot doesn't trip them.
- Stepping by source line (a macro is one step) or by instruction in the Disassembly view; Step Out; Pause.
- Call stack named after labels, with callers recovered from the 6510 stack.
- Variables: registers (editable), flags, raster line and cycle, every label with its byte, VIC-II/CIA registers. Memory opens in the hex editor; hover and the Debug Console evaluate labels, registers and addresses.
- A CPU JAM stops the debugger as an exception.
- New guide: [Debugging](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/debugging.md). New setting `rasterkick.debug.trace`.

### Documentation

- User guides included in the extension and on GitHub: getting started, settings, running, AI agents, troubleshooting. **RasterKick: Open Documentation** opens them; also in the status bar menu and the Setup panel (**Settings guide**).
- **Get started with RasterKick** walkthrough (Help → Welcome).
- Settings link to the matching section of the settings guide.

### M1: build and run

- Build with Kick Assembler (task + command, ⇧⌘B): errors and warnings in the Problems panel with exact ranges, also in imported files; memory map in the output; never empties `bin/`.
- Run in VICE, RetroDebugger (launch-only: `-pass`, `.dbg` source view, your breakpoints) or a custom command (Ctrl+F5); Stop Emulator.
- Doctor: finds Java, KickAss.jar, VICE, RetroDebugger, c1541, petcat, exomizer; versions, macOS quarantine, VICE MCP build.
- Setup panel: every path and option on one page, per-OS paths, User/Workspace scope.
- Status bar `VICE · NTSC` with a menu; NTSC/PAL toggle.
- Import settings from kickass-c64, kickassembler, kickass-studio, vs64, x16-kickAss.
- `rasterkick.json` per project (with schema).
- Kick Assembler syntax highlighting (`kickass` language id).
- AI: RasterKick MCP server (`rk_project_info`, `rk_build`, `rk_diagnostics`) for Copilot (automatic), Claude Code and any MCP agent; ✨ Fix with agent; agent tool log.

### M0

- Scaffold: `kickass` language registration, status bar item, About command.
