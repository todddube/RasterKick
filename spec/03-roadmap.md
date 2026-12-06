# RasterKick: roadmap

## Spikes (do these first: each one is a day or less, and each answers an open question)

| #   | Question                                                                                                                                                                                                                                                                                                | How                                                                                                                                                                                                                                      | Blocks     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| S1  | Does a VICE 3.10 checkpoint → `62` stopped → step over → step out (`73`) flow work end-to-end from Node?                                                                                                                                                                                                | ✅ 2026-12-06: yes. `ViceSession` (core/vice) passes checkpoint, step, step over, step out, condition, pause and read-while-running against VICE 3.10, 3 runs in a row (`RK_RUN_EMULATORS=1`). Two VICE quirks found, see research/03 §1 | M2         |
| S2  | Does **RetroDebugger 1.0.0** (not HEAD) have `server/capabilities`, `server/events/subscribe`, `step/*`? Does it push breakpoint events?                                                                                                                                                                | Enable WS in settings.hjson (backup first), run the bundled `retrodebugger-websockets-client-test.js` and a probe script                                                                                                                 | M3         |
| S3  | Raster breakpoint on VICE: what condition expression stops at raster line N?                                                                                                                                                                                                                            | Try `cond RL == $32` on a checkpoint in the 3.10 monitor                                                                                                                                                                                 | M3 (D10)   |
| S4  | ✅ `-pass` reaches the running instance on macOS ("Parameters sent to instance pid=…"). Still to check by eye: does `-debuginfo` reload too                                                                                                                                                             | n/a                                                                                                                                                                                                                                      | n/a        |
| S5  | ✅ KickAss diagnostics latency: cold JVM per keystroke vs. a persistent helper                                                                                                                                                                                                                          | Time 50 runs on `scroller.asm`                                                                                                                                                                                                           | M2 / M4    |
| S6  | Ultimate REST: documented (research/05 §7: `POST /v1/runners:run_prg`, `X-Password`, fw ≥ 3.11). **Remaining:** check the owner's firmware version (`GET /v1/info`)                                                                                                                                     | one `curl`                                                                                                                                                                                                                               | M3 (F1)    |
| S7  | ✅ Reuse c64-agent-kit's `config.json` (`$XDG_CONFIG_HOME/c64-agent-kit/`, `%APPDATA%` on Windows) and its `C64_*` env vars; RasterKick adds a `retrodebugger` key                                                                                                                                      | n/a                                                                                                                                                                                                                                      | n/a        |
| S9  | ~~Agent config formats~~: **mostly resolved on paper** (research/05 §6). Remaining: **S9b** Cline/Kilo Code formats; **S9c** does `workbench.action.chat.open` work under the Copilot harness?; **S9d** does Claude Code accept a shared `.mcp.json` with Copilot? Verify each with a real adapter test | One adapter test each                                                                                                                                                                                                                    | M1 (AI)    |
| S10 | Skills versioning between c64-agent-kit and RasterKick                                                                                                                                                                                                                                                  | Decide pin/submodule/npm                                                                                                                                                                                                                 | M3         |
| S11 | ~~Webview components~~: **resolved**: `@vscode-elements/elements` 2.5.x + `@vscode/codicons`                                                                                                                                                                                                            | n/a                                                                                                                                                                                                                                      | n/a        |
| S12 | Headless test runner for agents: VICE `-console -warp` vs `c64-ready` (hayesmaker)                                                                                                                                                                                                                      | Run both on the scroller; compare speed/fidelity                                                                                                                                                                                         | M4         |
| S13 | Faster diagnostics: `zstarczali/r65` (KickAss-compatible Rust assembler) or `tree-sitter-kickass` as a parser source                                                                                                                                                                                    | Compatibility test on C64-Projects                                                                                                                                                                                                       | M4 / later |
| S8  | ✅ `/Applications/vice-arm64-gtk3-3.10` is the `-mcpserver` fork (MCP default port **6510**, same as `-remotemonitor`); `vice-arm64-gtk3` is stock. Doctor and Setup label it. Companion registration: M3                                                                                               | n/a                                                                                                                                                                                                                                      | n/a        |

## M0: Scaffold (½ week): ✅ done 2026-12-05

- Monorepo, esbuild, ESLint/Prettier, MIT LICENSE, CI (macOS/Win/Linux unit tests), `vsce` and `ovsx` packaging dry runs.
- Golden fixtures from `research/samples`.
- **Exit:** an empty extension activates on `.asm`, and the CI is green.

## M1: Build and Run (1–2 weeks): ✅ done 2026-12-05

Shipped: Doctor, project detection + `rasterkick.json` (with schema), async build task with `-asminfo` problems, Kick Assembler grammar, Run in VICE / RetroDebugger (launch-only, `-pass`, `.dbg`, synced breakpoints) / custom command, shared c64-agent-kit tool config, status bar + menu, NTSC/PAL toggle, Setup panel, import from other C64 extensions, the RasterKick MCP server (`rk_project_info`, `rk_build`, `rk_diagnostics`) with the VS Code bridge and headless fallback, the MCP provider for VS Code agents, Claude Code + Copilot hand-off, and ✨ Fix with agent. Deferred to M2: per-agent adapters beyond Claude Code/Copilot (a copy-the-command option covers the rest).

- A1 Doctor, A2/A3 project detection + `rasterkick.json`, B1–B4 build task + problem matcher, C1 grammar.
- D1 Run in VICE / RetroDebugger (**launchOnly mode with `-pass`, `-debuginfo`, `-symbols`, generated `-breakpoints`**) / custom command.
- G1 shared tools config. H1 status-bar switches, H2 Setup panel (toolchain + run/debug cards), H3 import from other extensions.
- **AI:** RasterKick MCP server (stdio + local bridge) with `rk_project_info`, `rk_build`, `rk_diagnostics`; `registerMcpServerDefinitionProvider` (`engines.vscode >= 1.105`); Claude Code + Copilot adapters via a shared `.mcp.json`; ✨ Fix with agent.
- **Exit:**
  - Every buildable project in C64-Projects builds from VS Code with errors in Problems.
  - Ctrl+F5 runs it in VICE, or in RetroDebugger with source view, with a one-setting switch between them.
  - At this point CaptainJiNX's extension can be uninstalled.

## M2: Language server + VICE debugger (3–4 weeks)

**Status (2026-12-06): VICE debugger and language server done; M2 AI next.**

| Item                                                                   | Status                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1 binary monitor from Node                                            | ✅ `core/vice` (codec, monitor, `ViceSession`); live tests                                                                                                                                                               |
| D2 reuse via `dd` autostart                                            | ✅ the debugger starts VICE empty, sets breakpoints, then autostarts over the monitor                                                                                                                                    |
| D3 DAP adapter (VICE)                                                  | ✅ `extension/src/debug/` (inline; no `vscode` import, so it can move to its own package). F5 without launch.json                                                                                                        |
| D4 breakpoints                                                         | ✅ gutter (moved to the next code line), conditional (VICE expressions, incl. `RL == $80`), instruction breakpoints                                                                                                      |
| D5 stepping                                                            | ✅ by source line (macros are one step) or instruction; step out (`73`); pause. Restart: not yet                                                                                                                         |
| D6 variables                                                           | ✅ registers (editable) + flags + raster line/cycle, labels with values (editable), hardware registers; hover + Debug Console evaluate. Typed watch expressions (`word`, ranges): not yet                                |
| D7 memory                                                              | ✅ `readMemory`/`writeMemory` (hex editor), CPU view. Bank selector: not yet                                                                                                                                             |
| D8 disassembly                                                         | ✅ (pulled forward from M3) 6502 + stable illegal opcodes, labels, source lines, backwards paging                                                                                                                        |
| D9 `.break` / `.watch`                                                 | ✅                                                                                                                                                                                                                       |
| D10 raster breakpoints                                                 | ⏳ needs a re-arm design (a range checkpoint with `RL == N` re-fires on every instruction of the line after Continue). Workaround documented: `RL == N` condition on a line breakpoint                                   |
| D11 watchpoints                                                        | ✅ data breakpoints on labels/addresses + `.watch`; armed at the BASIC `SYS` entry so the KERNAL boot doesn't trip them                                                                                                  |
| D12 JAM                                                                | ✅ stops as an exception (`-jamaction 2`)                                                                                                                                                                                |
| S5 diagnostics latency                                                 | ✅ a full KickAss run of `scroller` (the largest project) takes ~250 ms (~180 ms with `-noeval`): a cold JVM per check behind a 500 ms debounce is fine; no persistent helper                                            |
| C2 on-type diagnostics                                                 | ✅ in the **extension** (not the server): `-replacefile` per unsaved buffer, temp `-odir`, same Problems collection as builds (no duplicates)                                                                            |
| C3 parser                                                              | ✅ `core/src/lang`: lexer + statement parser + `Program` (imports, libdirs, scopes, namespaces, `@root`, multi-labels). 99.2 % of 15 204 references in C64-Projects resolve (the rest are built-ins / non-KickAss files) |
| C4 navigation                                                          | ✅ definition, references, rename (scope-aware, across imports, clash check), highlights, outline, workspace symbols                                                                                                     |
| C5 completion                                                          | ✅ mnemonics, symbols in scope, members, directives + built-ins from the user's KickAss.jar (`-asminfo libraries\|directives`, cached), snippets, signature help                                                         |
| C6 hover                                                               | ✅ opcode table with cycles/flags, labels (doc comment, last-build address), numbers/constants → VIC-II/SID/CIA registers                                                                                                |
| C7 semantic tokens                                                     | ⏳ later (the TextMate grammar covers highlighting)                                                                                                                                                                      |
| M2 AI (symbol/memory/debug tools, ✨ Why did it crash?, more adapters) | next                                                                                                                                                                                                                     |

VICE 3.10 quirks found while building this (research/03 §1): acks and events are not ordered relative to each other (`aa` is acked before VICE really resumes), temporary checkpoints race with `aa`, a 64 KiB memory read reports length 0, and autostart/reset while running emit a stop first.

- C2–C7 LSP (diagnostics, parser, defs/refs/**rename**, completion, hover, semantic tokens).
- D2 VICE reuse, D3 DAP with **ViceBackend**, D4 breakpoints, D5 stepping, D6 variables, D7 memory, D9 `.break`/`.watch`, D11 watchpoints, D12 JAM.
- **AI:** symbol/memory-map/hardware tools + resources, debug tools sharing the VS Code session (VICE), LM tools for editor-only bits, ✨ Why did it crash?, OpenCode/Codex/Gemini adapters.
- **Exit:**
  - F5 on `spritemove/main.asm` stops at a gutter breakpoint in VICE.
  - Step over and step out work; registers and labelled memory show up.
  - Rename of a label works across `#import`s.

## M3: RetroDebugger live + C64 views + deploy (2–3 weeks)

- **RetroDebuggerBackend (live WS mode)** behind the same DAP. Raster breakpoints D10. Disassembly D8.
- E1 screen view, E2 VIC-II panel. B5 post-build, B6 memory map.
- F1 Send to Ultimate. G2 MCP config.
- **AI:** screenshot (image + PETSCII text) / run_until (MCP Tasks) / measure / input tools, **Agent Plugin** (skills + MCP), skills installer (3 folders), AGENTS.md + `@AGENTS.md` generator, companion servers, Grok Build/Cline/Kilo adapters.
- **Exit:**
  - The same launch config debugs in VICE or RetroDebugger by changing `backend`.
  - A raster breakpoint at line $32 stops in both.
  - The PRG runs on the Ultimate II+ from VS Code.

## M4: Timing and polish → public 1.0 (2–3 weeks)

- E3 raster timeline + cycle stopwatch (NTSC 17095 / PAL 19656), E4 sprite/charset viewers, E5 SID panel.
- A4 templates (demo takeover skeleton from the `c64-demo-framework` skill).
- Persistent KickAss helper (if S5 says it's needed).
- **AI:** build-run-verify loop, `rk_profile_frame`, frame budget, transparency panel, MCPJam eval suite in CI.
- Docs site, walkthrough (VS Code "Getting Started"), icon, Marketplace + Open VSX publish.

## Later

- C8 `kickass_ls` engine option.
- F2 debugging on a real C64U via RD `-c64u`.
- G3 CLI.
- ACME/ca65 support.
- Sprite/charset editors (or integrate the Spritemate webview).

## Risks

| Risk                                                                           | Mitigation                                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| RD 1.0.0 lacks the WS endpoints seen at HEAD                                   | S2 first. launchOnly mode always works. Poll `cpu/status` if there are no events                              |
| RD license unclear                                                             | Never bundle or vendor it; talk to it over sockets/CLI only                                                   |
| VICE pauses on every command, so live views stutter                            | Refresh views only while stopped; "live peek" is opt-in with a throttle                                       |
| JVM startup makes on-type diagnostics feel slow                                | Debounce + cancel; persistent helper in M4                                                                    |
| Language-id conflicts with installed KickAss extensions                        | Own id `kickass` + "Disable conflicting extensions" command                                                   |
| VS Code AI platform churn (harnesses, participants deprecated, mcp.json moved) | MCP-first; Agent Plugin; no reliance on deprecated APIs; `engines` floor 1.105                                |
| c64bridge (or similar) adds KickAss support and covers the agent use case      | Our edge is the editor (language server, DAP, shared session, settings UX); offer it as a companion (ADR-005) |
| Agent config formats drift                                                     | One small adapter per agent; S9; adapters can be disabled individually                                        |
| An agent misuses write tools (poke, deploy)                                    | Read-only default, confirm on writes, deploy always confirmed, transparency log                               |
| Gatekeeper quarantine on VICE/RD                                               | Doctor detects it and explains; never strips it silently                                                      |
