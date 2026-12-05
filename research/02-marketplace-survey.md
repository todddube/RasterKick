# 02: Marketplace survey: C64 / Kick Assembler / VICE extensions (2026-12-05)

Numbers: VS Code Marketplace Gallery API and each extension's `package.json`. Repo activity: GitHub/GitLab API. Open VSX: `open-vsx.org/api`. Snapshot as of 2026-12-05.

## Ranked for a KickAss + VICE developer on macOS arm64

| #   | ID                                          | Name                                | Installs              | Rating   | Latest                                                          | License    | Repo activity             | Editing                                                                                                                                                                             | Run / Debug                                                                                                                                             |
| --- | ------------------------------------------- | ----------------------------------- | --------------------- | -------- | --------------------------------------------------------------- | ---------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `paulhocker.kick-assembler-vscode-ext`      | Kick Assembler 8-Bit Retro Studio   | 5.4k (+4.7k Open VSX) | 4.67 (3) | 0.23.3, 2024-04                                                 | MIT        | GitLab, push 2025-07, 21★ | **Best KickAss editing**: on-the-fly diagnostics, completion across imports, hover, outline, go-to-def, references, folding, memory-layout view, 65c02/45gs02                       | Build/Run with any emulator command line; "Debug" only _launches_ C64 Debugger/RetroDebugger. **No DAP**                                                |
| 2   | `rosc.vs64`                                 | VS64                                | 19.2k                 | 4.75 (4) | Marketplace 2.6.2 (2025-08); **GitHub VSIX 2.8.3 (2026-11-28)** | Apache-2.0 | very active, 189★         | Multi-assembler (ACME, KickAss _partial_, cc65, llvm-mos, Oscar64, BASIC, Rust), ninja builds                                                                                       | **Only real DAP over VICE binary monitor that supports KickAss.** Built-in 6502 emulator. VIC/SID/registers. Issue #79: RetroDebugger support requested |
| 3   | `sanmont.kickass-studio`                    | Kick Assembler Studio               | 6.4k                  | 4.5 (2)  | 1.0.8, 2021                                                     | MIT        | abandoned (2023)          | LSP: errors, hover, go-to-def, refs                                                                                                                                                 | DAP over VICE **text** remote monitor. LSP crash issue open                                                                                             |
| 4   | `CaptainJiNX.kickass-c64` _(installed)_     | KickAss (C64)                       | 8.2k                  | 4.5 (4)  | 1.7.1, 2025-08                                                  | MIT        | low activity, 28★         | syntax, hover tables, diagnostics                                                                                                                                                   | launch VICE / C64 Debugger. No DAP. Not on Open VSX                                                                                                     |
| 5   | _(no extension)_ `cybersorcerer/kickass_ls` | Kick Assembler Language Server (Go) | n/a                   | n/a      | v1.1.1, 2026-08, **darwin-arm64 binary**                        | Apache-2.0 | small, new                | **Richest LSP**: diagnostics, completion, hover, go-to-def, cross-file refs, semantic tokens, formatting, signature help, C64 memory map. "A dedicated VSCode extension is planned" | none                                                                                                                                                    |
| 6   | `entan-gl.cc65-vice`                        | VS65 Debugger                       | 6.3k (+27k Open VSX)  | n/a      | 8.2.0, 2024-07                                                  | MIT        | 42★                       | ca65/cc65 only                                                                                                                                                                      | DAP over VICE binary monitor, cycle counters, sprite/memory panels. **Reference design**                                                                |
| 7   | `Vrokin.x16-kickAss`                        | x16-KickAss                         | 731                   | n/a      | 2020                                                            | MIT        | dead                      | syntax                                                                                                                                                                              | Commander X16 only                                                                                                                                      |
| 8   | `tomconte.kickassembler`                    | Kick Assembler (C64)                | 6.3k                  | 3.67     | 2016                                                            | n/a        | archived                  | syntax                                                                                                                                                                              | n/a                                                                                                                                                     |

## Other relevant

| ID                                                             | Installs | Notes                                                                   |
| -------------------------------------------------------------- | -------- | ----------------------------------------------------------------------- |
| `tlgkccampbell.code-ca65` _(installed)_                        | 26.7k    | ca65 syntax + problem matchers                                          |
| `EngineDesigns.retroassembler`                                 | 27.6k    | Retro Assembler, multi-CPU; no repo                                     |
| `gverduci.c64basicv2`                                          | 3.6k     | BASIC V2, petcat, VIC/SID side views (BSD-3)                            |
| `dabadab.64tass-langserv`                                      | 72       | 64tass LSP (2026)                                                       |
| `floooh.vscode-kcide`                                          | 1.9k     | wasm emulator + DAP (C64), own assembler; nice UX model                 |
| `xoofx.retro-c64`                                              | 254      | DAP to RetroC64 .NET runtime                                            |
| `MennoHomanWindigo.spritemate-visual-studio-code-plugin`       | 28       | Spritemate in a webview (2026-11)                                       |
| `Felsir.koala-viewer`, `MennoHomanWindigo.soundtracker-player` | tiny     | `.kla` viewer, `.sid` player custom editors                             |
| `claui.vice-settings`                                          | 187      | VICE keymap/hotkey syntax                                               |
| `Yazwh0.bitmagic`                                              | 41.5k    | Commander X16 debugger: **good UI model** for memory/sprite/layer views |

Non-VS Code companions: C64 Studio (Win), CBM prg Studio (Win), Relaunch64 (Java), RetroDebugger, Regenerator 2000 (Rust TUI, VICE-connected, exports KickAss), SpritePad/CharPad, Spritemate (web), kicknvim (Neovim).

## Added in the second review pass (2026-12-05)

New or updated: `8bitworkshop.8bitworkshop` (NES/Atari/C64 build-run-debug), `highbyte.dotnet-6502-debugger` 0.4.1, `datatrash.mos`, `lukka.c64jasm-devtools`, `corklang.cork-lang`, `JMP-EA31.sane-trse`, `zsolt-tarczali.vma-assembler` (+ **zstarczali/r65**, a KickAss-5.25-compatible Rust assembler), `froogle/tree-sitter-kickass`. **None of the KickAss extensions has AI/agent features.** AI/MCP prior art: [research/05](05-ai-prior-art-and-agent-ecosystem.md).

## Key observations

1. **The `kickassembler` language ID is claimed by 5 extensions** and the `kickassembler.*` settings prefix by two. RasterKick must use its **own** ids (`rasterkick.*`) and must not register the `kickassembler` language id (or must declare `extensionDependencies`/conflicts carefully). Proposal: language id `kickass`, with a one-click "disable conflicting extensions" helper.
2. **VS64's Marketplace build is a year behind its GitHub releases.** Don't benchmark against the Marketplace listing.
3. Ratings are statistically meaningless (≤4 ratings each). **Install counts and repo activity are the real signal:** VS64 is the most-used/active; paulhocker is the best KickAss editor but stalled.

## Gaps nobody fills (= RasterKick's reason to exist)

1. **No extension combines a strong KickAss LSP + a DAP debugger on the VICE binary monitor.** (paulhocker: LSP, no DAP. VS64: DAP, weak KickAss. sanmont: both, but dead + old text monitor.)
2. **`kickass_ls` has no VS Code client.**
3. **No live VICE views for KickAss:** memory/VIC-II maps, screen/charset/sprite views from the running machine, raster/cycle profiling, `.break`/`.watch` sync into a running emulator.
4. **No RetroDebugger integration beyond "launch it".** Nobody uses its WebSocket server or MCP server.
5. **No NTSC/PAL-aware tooling** (cycle budget per frame, raster timeline).
6. **No hardware deploy** (Ultimate II+ / C64U REST/FTP) in any KickAss extension.
7. Thin asset tooling (charset/PETSCII/sprite editors), thin Open VSX presence.

## Name check

| Candidate                         | Status                                                                      |
| --------------------------------- | --------------------------------------------------------------------------- |
| C64Tools                          | crowded on GitHub (runar-eh/C64tools, DDecoene/C64Tools, two Homebrew taps) |
| KickVice                          | free                                                                        |
| RetroForge 64                     | soft collision ("RetroForge" used)                                          |
| Kickstand64                       | free (but `kickstand` taken on npm)                                         |
| VICE Bridge                       | **taken** (MihaMarkic/vice-bridge-net)                                      |
| BreadBin                          | **taken** in the C64 space                                                  |
| **RasterKick**                    | **free** on Marketplace, Open VSX, npm, GitHub → **chosen**                 |
| BorderFlash, VICEKick, KickRaster | free (alternatives)                                                         |
