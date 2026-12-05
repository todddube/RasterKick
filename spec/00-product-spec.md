# RasterKick: product spec

> A VS Code extension for Commodore 64 development with **Kick Assembler**, debugging in **VICE** _or_ **RetroDebugger** (configurable), with NTSC-first timing tools and hardware deploy.

Status: **draft v0.1** (2026-12-05). Research basis: [`../research/`](../research/).

## 1. Why build it

None of the existing extensions combines all of these (research [02](../research/02-marketplace-survey.md) §Gaps):

- a strong Kick Assembler language server: go-to-definition, references, **rename**, completion, on-type errors;
- a real in-editor debugger (DAP): gutter breakpoints, stepping, registers, memory;
- **both** VICE and RetroDebugger as debugger backends;
- NTSC/PAL raster and cycle awareness;
- deploy to real hardware (Ultimate II+ / C64 Ultimate).

What exists instead:

- paulhocker edits well but cannot debug.
- VS64 debugs well but treats Kick Assembler as a second-class language.
- sanmont did both, but is abandoned.
- The installed CaptainJiNX extension only launches the emulator.

## 2. Users

- **Primary:** the owner (RetroDubTRVA). macOS arm64, KickAss 5.25, VICE 3.10, RetroDebugger 1.0.0, NTSC hardware, Ultimate II+. Settings also sync to a Windows machine with `C:\C64\...` paths.
- **Secondary:** demo-scene and hobby KickAss developers on macOS/Windows/Linux, and VSCodium and Grok Build (formerly Cursor) users (via Open VSX).
- **Tertiary:** AI agents (Claude Code) working in the same repo. They use the same build/run engine as the human, via tasks/CLI and the RetroDebugger/VICE MCP servers.

## 3. Goals and non-goals

**Goals**

1. Running "Build → Run → hit a breakpoint" from a fresh install should take **under 2 minutes** on a Mac that already has the tools. `RasterKick: Doctor` finds everything.
2. Debugging works the same against **VICE** and **RetroDebugger**. The user switches between them by changing **one setting** or picking a launch configuration.
3. Every tool path, argument and port is configurable, **per OS**, with sensible auto-detection.
4. NTSC first: budgets and views default to 17095 cycles/frame; PAL is one toggle away.
5. **AI-native but agent-agnostic:** any agent the user picks can build, run, debug, see the screen and read C64 docs through RasterKick's tools, with read-only defaults and explicit confirmation for writes.
6. **No JSON required:** every path and option can be set, checked and auto-detected in a visual Setup panel.
7. Keep the extension MIT-licensed and publish it to both the VS Code Marketplace and Open VSX.

**Non-goals (v1)**

- Other assemblers (ACME, ca65, 64tass): the architecture allows them, but v1 is KickAss only.
- Bundling VICE, RetroDebugger or KickAss.jar (licensing: research [03](../research/03-technical-feasibility.md) §5).
- A built-in 6502 emulator (VS64 has one; we rely on real emulators).
- Full sprite/charset editors in v1. Viewers only; editors are deferred to v2.

## 4. Features

Each feature has an id, a priority, and the milestone it ships in.

### A. Toolchain and project

| ID  | Feature                                                                                                                                                                                                                                                                                                                                                                                                      | P   | M   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | --- |
| A1  | **Doctor** command and status-bar item. Finds Java (setting → `JAVA_HOME` → `/usr/libexec/java_home` → PATH), KickAss.jar, VICE `x64sc` (prefers `bin/` wrappers, picks the newest of several installs deterministically), RetroDebugger, c1541, petcat, exomizer. Reports versions, macOS quarantine flags, missing RetroDebugger ROMs, and the VICE flavour (e.g. a `-mcpserver` build and its port clash) | P0  | M1  |
| A2  | Project detection that matches the C64-Projects conventions: `main.asm`, else a single top-level `.asm`, else `rasterkick.json` `"main"`; output to `<project>/bin/`                                                                                                                                                                                                                                         | P0  | M1  |
| A3  | Optional `rasterkick.json` per project: main file, output dir, libdirs, video standard, emulator/debugger choice, post-build steps (exomizer, c1541 → d64)                                                                                                                                                                                                                                                   | P1  | M1  |
| A4  | Templates: `RasterKick: New Project` (basic, demo takeover skeleton with NTSC/PAL detect, RUN/STOP exit)                                                                                                                                                                                                                                                                                                     | P2  | M4  |

### B. Build

| ID  | Feature                                                                                                                                                              | P   | M   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| B1  | Async build (no blocking the extension host) as a **VS Code Task provider** (`rasterkick` task type) with a problem matcher. Build errors land in the Problems panel | P0  | M1  |
| B2  | Always emits `-debugdump` (`.dbg`) + `-vicesymbols` (`.vs`) for debug builds. Release builds are clean                                                               | P0  | M1  |
| B3  | Never deletes the whole `bin/` (the installed extension does by default). Only removes RasterKick's own artifacts                                                    | P0  | M1  |
| B4  | Honors `KickAss.cfg`; extra args, plugin classpath and `-define`s via settings / `rasterkick.json`                                                                   | P1  | M1  |
| B5  | Post-build pipeline: exomizer, d64 creation via c1541, custom commands                                                                                               | P2  | M3  |
| B6  | Memory map view from `-showmem` / `.dbg` segments, with overlap warnings                                                                                             | P2  | M3  |

### C. Language (LSP)

| ID  | Feature                                                                                                                                            | P     | M                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------ |
| C1  | Syntax highlighting: a new TextMate grammar for KickAss 5.x, including illegal opcodes and the 65c02 variants KickAss supports                     | P0    | M1                                         |
| C2  | On-type diagnostics via KickAss `-noeval -replacefile -asminfo errors                                                                              | files | syntax -nooutput` (debounced, cancellable) | P0  | M2  |
| C3  | Own incremental parser: labels, `{}` scopes, `.namespace`, `.const`/`.var`, `.macro`, `.function`, `.pseudocommand`, `#import`/`#importonce` graph | P0    | M2                                         |
| C4  | Go to definition, find references, **rename** (scope-aware, across imports), document/workspace symbols, outline                                   | P0    | M2                                         |
| C5  | Completion (mnemonics, directives from `asminfo [directives]`, library functions, symbols in scope) and signature help for macros/functions        | P1    | M2                                         |
| C6  | Hover: opcode (cycles, flags, illegal), VIC/SID/CIA register docs, label address (from the last `.dbg`), number base conversions                   | P1    | M2                                         |
| C7  | Semantic tokens from `asminfo [syntax]`                                                                                                            | P2    | M2                                         |
| C8  | Alternative engine: use `kickass_ls` (Go, Apache-2.0) as a sidecar when `rasterkick.language.engine = "kickass_ls"`                                | P3    | later                                      |

### D. Run and debug (the core)

| ID  | Feature                                                                                                                                                                                        | P   | M                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------ |
| D1  | **Run** (no debug) in the configured emulator: VICE, RetroDebugger, or a custom command line                                                                                                   | P0  | M1                 |
| D2  | **Reuse a running emulator**: VICE via binary-monitor autostart (`dd`), RetroDebugger via `-pass`                                                                                              | P0  | M1 (RD), M2 (VICE) |
| D3  | DAP debug adapter `type: "rasterkick"` with `"backend": "vice" \| "retrodebugger"`. Supports launch **and** attach                                                                             | P0  | M2 (VICE), M3 (RD) |
| D4  | Source-level breakpoints from the gutter, mapped through `.dbg`. Conditional breakpoints (VICE condition expression) and hit counts                                                            | P0  | M2                 |
| D5  | Step in / over / out, pause, continue, restart (rebuild + reload)                                                                                                                              | P0  | M2                 |
| D6  | Variables: CPU registers + flags, labels as watch expressions (`byte`, `word`, `[addr..+n]`), VIC/SID/CIA register groups                                                                      | P0  | M2                 |
| D7  | Memory: the VS Code hex view via DAP `readMemory`/`writeMemory`, with a bank selector (cpu/ram/rom/io)                                                                                         | P1  | M2                 |
| D8  | Disassembly view (DAP `disassemble`) with labels                                                                                                                                               | P1  | M3                 |
| D9  | `.break` / `.watch` directives become breakpoints and watchpoints automatically                                                                                                                | P1  | M2                 |
| D10 | **Raster breakpoints** ("stop at raster line N") as function breakpoints `raster:$32`. RetroDebugger supports these natively; VICE emulates them with a checkpoint on `$d012` plus a condition | P1  | M3                 |
| D11 | Memory watchpoints (load/store), from the editor or the `.watch` directive                                                                                                                     | P1  | M2                 |
| D12 | JAM detection: shows a "CPU JAM at $xxxx" stopped reason, not a hang                                                                                                                           | P1  | M2                 |

### E. C64 views (webviews / tree views)

| ID  | Feature                                                                                                                                                | P   | M   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | --- |
| E1  | **Screen view**: the emulator frame when paused (VICE `84`+`91`, RetroDebugger `screen/snapshot`)                                                      | P1  | M3  |
| E2  | **VIC-II panel**: mode, bank, screen/charset/bitmap pointers, sprite table (pos, colour, MC, expand), decoded from `$d000-$d02e` + `$dd00`             | P1  | M3  |
| E3  | **Raster timeline**: per-frame bar (NTSC 263×65 or PAL 312×63), current raster/cycle, badlines, IRQ markers, a cycle stopwatch between two breakpoints | P2  | M4  |
| E4  | Sprite/charset viewer from live memory                                                                                                                 | P2  | M4  |
| E5  | SID register panel                                                                                                                                     | P3  | M4  |

### F. Deploy and hardware

| ID  | Feature                                                                                                                                                                                                     | P   | M     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| F1  | **Send to Ultimate**: `POST /v1/runners:run_prg` (octet-stream) on Ultimate II+/U64/C64U, firmware ≥ 3.11, `X-Password` when set (≥ 3.12), 203 = success; probe `/v1/info`; FTP to `/Usb0/Dev/` as fallback | P1  | M3    |
| F2  | RetroDebugger `-c64u` backend: debug on the real C64 Ultimate through RetroDebugger                                                                                                                         | P3  | later |

### G. Agent / automation

| ID  | Feature                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | P   | M     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| G1  | A shared tool config (`~/.config/rasterkick/tools.json`) **also readable by `c64-agent-kit/c64.py`**, so the human and agent toolchains never disagree                                                                                                                                                                                                                                                                                                                                                                                                  | P1  | M1    |
| G2  | `RasterKick: Configure MCP` writes a project `.mcp.json` entry for RetroDebugger's MCP (`--mcp-live` bridge to the running instance)                                                                                                                                                                                                                                                                                                                                                                                                                    | P2  | M3    |
| G3  | A CLI `rasterkick` (the same core package, no VS Code) for CI / agents: `build`, `run`, `doctor`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | P3  | later |
| G4  | **Agent-agnostic AI layer**: an MCP-first RasterKick MCP server (+ LM tools for editor-only capabilities), an agent picker (Claude Code, Copilot, OpenCode, Codex, Gemini CLI, Grok Build/Cursor, Cline, Kilo Code), an Agent Plugin (skills + MCP), optional companion MCP servers (RetroDebugger, vice-mcp, c64bridge, Regenerator 2000), ✨ actions (Fix build error, Why did it crash?, Explain, Count cycles, Review, New effect, build-run-verify loop), skills installer, AGENTS.md generator. **Full spec: [04-ai-agents.md](04-ai-agents.md)** | P0  | M1→M4 |

### H. Settings experience

| ID  | Feature                                                                                                                                                                             | P   | M     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| H1  | Status-bar quick switches: backend, NTSC/PAL, agent                                                                                                                                 | P0  | M1    |
| H2  | **Setup panel** (webview): auto-detect, live ✔/✘ validation, browse/drag-drop paths (understands `.app` bundles), per-OS tabs, test-launch/test-connection buttons, arg chip editor | P0  | M1–M2 |
| H3  | **Import from other C64 extensions** (kickass-c64, kickassembler, kickass-studio, vs64) + disable conflicting extensions                                                            | P1  | M1    |
| H4  | Walkthrough (Get Started), JSON schemas for `launch.json` / `rasterkick.json`                                                                                                       | P2  | M4    |

Full spec: [05-settings-experience.md](05-settings-experience.md).

## 5. Debugger backend matrix

| Capability                      | VICE (binary monitor)                                               | RetroDebugger (WebSocket)                                             |
| ------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| launch / reload                 | spawn `x64sc -binarymonitor …`; reload: reset `cc` + autostart `dd` | spawn with `-prg -debuginfo -symbols`; reload: `-pass`                |
| exec breakpoints                | ✔ `12`                                                              | ✔ `cpu/breakpoint/add`                                                |
| conditional                     | ✔ `22`                                                              | ✘ (handled by the adapter: auto-continue when the condition is false) |
| memory watchpoints              | ✔ load/store                                                        | ✔ with comparison                                                     |
| raster breakpoint               | emulated                                                            | ✔ native                                                              |
| step in / over                  | ✔ `71`                                                              | ✔ `step/instruction`, `step/subroutine`                               |
| step out                        | ✔ `73`                                                              | emulated (temporary breakpoint on the return address)                 |
| register write                  | ✔ `32`                                                              | PC only (`makejmp`); UNVERIFIED                                       |
| memory read/write               | ✔ with banks                                                        | ✔ cpu view / raw ram                                                  |
| stopped events                  | ✔ `62`                                                              | ✔ `server/events/subscribe` (verify in 1.0.0)                         |
| screen                          | ✔ `84`                                                              | ✔ `screen/snapshot`                                                   |
| source view inside the emulator | ✘                                                                   | ✔ RetroDebugger's own UI (`-debuginfo`)                               |
| 1541 drive debugging            | memspace 1                                                          | `drive1541/*`                                                         |
| real hardware                   | ✘                                                                   | C64 Ultimate (`-c64u`)                                                |

The adapter queries capabilities at connect time and hides or disables unsupported UI (for example, register edit on RetroDebugger).

## 6. Competitive position (updated after the second review pass)

- **Editors and debuggers:** no single extension combines a KickAss language server with a DAP debugger on VICE and RetroDebugger (research 02).
- **AI:** C64 MCP servers exist (c64bridge, barryw/vice-mcp, RetroDebugger, Ultimate64MCP) and so do C64 skills (hayesmaker/c64-skills, c64-agent-kit). But **none is Kick Assembler-first, source-aware, or integrated with the editor's debug session**, and **no KickAss VS Code extension exposes tools to agents**. RasterKick complements those servers rather than cloning them ([ADR-005](adr/005-positioning-vs-c64-mcp-servers.md)).
- **Product Hunt:** no C64 dev tool has launched there. The closest analogues are embedded-dev AI tools (Chiplab, Embedist).

## 7. Success measures

- Builds and debugs every buildable project in `~/Github/C64-Projects` (lessons 01–10b, scroller, spritemove, plasma, Galactic Rasterbar) with zero per-project config, except where `rasterkick.json` is needed for multi-file directories.
- Breakpoint → stop → variables: under 300 ms round trip locally.
- Switching backend VICE ↔ RetroDebugger means changing one field.
- No blocking of the extension host. No orphaned emulator processes after a debug session ends (unless `keepEmulatorRunning`).
