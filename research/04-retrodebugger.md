# 04: RetroDebugger as a RasterKick backend

Source: the local install `/Applications/RetroDebugger-v1.0.0` (README, `docs/release-notes.txt`, `tools/retrodebugger-websockets-client-test.js`, `-help` output) plus `strings` on the binary. Items marked **(binary-derived)** come from the binary's strings, not documentation, so **verify them against a running instance before building on them.**

## Facts

- **Version:** 1.0.0. Release notes: "Vice emulation engine upgraded to Vice 3.10", "C64 Ultimate support", "MCP server support", camera/grabber for C64U HDMI.
- **Binary:** `Retro Debugger.app/Contents/MacOS/Retro Debugger`, Mach-O **universal (x86_64 + arm64)**, so it runs native on Apple Silicon. Note the **space in the path**.
- **Settings:** `~/Library/RetroDebugger/settings.hjson` (+ `layouts.dat`, `recents.dat`, `imgui.ini`, `defaultSymbols.hjson`).
- **ROMs:** must be configured once in Settings (the README lists the kernal, basic, chargen and dos1541 files). `doctor` should detect a first-run without ROMs.
- **License:** "(C) Marcin Skoczylas… some kind of FSF license", source at github.com/slajerek/RetroDebugger. **We only launch and talk to it; we never bundle it.**

## Command line (from `-help`)

| Flag                                                      | Use in RasterKick                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `-prg <file>`                                             | load the build output                                                                       |
| `-d64 / -tap / -crt / -reu <file>`                        | other media types                                                                           |
| `-debuginfo <file.dbg>`                                   | **KickAss `-debugdump` output**: source-level view inside RetroDebugger                     |
| `-symbols <file>`                                         | labels (VICE `.vs` / KickAss symbols)                                                       |
| `-breakpoints <file>`, `-watch <file>`                    | generated from VS Code gutter breakpoints / watch list                                      |
| `-wait <ms>`                                              | delay before tasks (old extensions used 2500)                                               |
| `-jmp <addr>`, `-autojmp`, `-alwaysjmp`                   | start strategy                                                                              |
| `-autorundisk`                                            | for d64 output                                                                              |
| `-snapshot <file>`                                        | fast restart from a known state                                                             |
| `-unpause`, `-reset`, `-detacheverything`                 |                                                                                             |
| `--layouts-file <file>`                                   | **per-project layout file** (commit it in the repo)                                         |
| `-c64` / `-c64u` (`-ultimate`)                            | emulator vs **real C64 Ultimate** backend                                                   |
| `-pass`                                                   | **send params to an already-running instance**: rebuild & reload without restarting the app |
| `-clearsettings`, `-fullscreen`, `-soundout`, `-playlist` |                                                                                             |

Note: old C64 Debugger had a numeric `-layout N` (used by captainjinx). The 1.0.0 help does not list it; layouts are named workspaces now. **Verify.**

## WebSocket debug server

- Enable: `RunDebuggerServerWebSockets: true`, port `RunDebuggerServerWebSocketsPort: 3563` (`$0DEB`), URL `ws://localhost:3563/stream`.
- Request: `{"fn": "<path>", "params": {...}, "token": "<optional>"}`. Responses echo `token`. Binary payloads: JSON + `\0` + bytes.
- Documented in the sample: `load`, `c64/reset/hard`, `c64/pause`, `c64/continue`, `c64/cpu/status`, `c64/cpu/memory/writeBlock`, `c64/ram/readBlock`, `c64/vic/read`, `c64/vic/write`, `c64/cpu/breakpoint/add|remove`, `c64/cpu/memory/breakpoint/add|remove` (access read/write, comparison, value), **`c64/vic/breakpoint/add|remove` (rasterLine)**, `c64/segment/read|write` (KickAss segments!).
- **(binary-derived)** Also: `c64/state`, `drive1541/cpu/breakpoint/*`, `drive1541/cpu/memory/*`, `drive1541/via/*`, `drive1541/cpu/registers/write`, `drive1541/cpu/makejmp`, `drive1541/cpu/counters/read`.
- Existing clients to read: the bundled Node sample; Go library github.com/mojzesh/c64d-ws-client.
- **Unknown:** whether the server pushes async "breakpoint hit / stopped" events (needed for a DAP `stopped` event) or must be polled via `c64/cpu/status`. Spike S2 in the roadmap.

## MCP server

- Enable: `RunMCPServer: true`, `MCPServerMode` (0 = ? stdio/http **unknown**), `MCPLogOutput`.
- **(binary-derived)** Tools: `retro_list_platforms`, `retro_start_platform`, `retro_stop_platform`, `retro_load`, `retro_reset`, `retro_pause`, `retro_continue`, `retro_warp`, `retro_step_instruction`, `retro_step_cycle`, `retro_step_subroutine`, `retro_cpu_status`, `retro_cpu_counters`, `retro_cpu_jump`, `retro_machine_state`, `retro_memory_read|write|search`, `retro_search_pattern`, `retro_disassemble`, `retro_assemble`, `retro_code_map`, `retro_breakpoint_add|list|remove`, `retro_memory_breakpoint_add|list|remove`, `retro_watch_add|list|remove`, `retro_segment_read|write`, `retro_screenshot`, `retro_snapshot_save|load|quick_save|quick_load`, `retro_input_key`, `retro_input_joystick(_state)`, `retro_media_detach`, `retro_reconnect`, `retro_transport_diagnostics`. Has a "bridge mode" (`CMCPServer::SetBridgeMode`), prompts and static resources.
- Relevance: an AI agent (Claude Code) can drive RetroDebugger directly. RasterKick can **write the MCP config** for the project (`.mcp.json`) rather than reimplement it.

## Additions from upstream source (github.com/slajerek/RetroDebugger HEAD, read 2026-12-05)

- **Async events exist:** `server/events/subscribe {event}` with `breakpoint`, `emulation.paused`, `emulation.continued`, `emulation.reset`, `media.loaded`. That resolves the "must we poll?" question above, **if the 1.0.0 build has them** (HEAD vs release: UNVERIFIED, spike S2).
- Discovery: `server/hello`, `server/capabilities`, `server/endpoints`, `server/events`, `server/platforms`. **Use `capabilities` at connect time** and degrade features accordingly.
- More endpoints at HEAD: `step/instruction|cycle|subroutine`, `run/frames`, `warp/set|get`, `sid|cia/read|write`, `watch/*`, `snapshot/*`, `screen/snapshot`, `cpu/disassemble|assemble|codemap`, `memory/search`, `input/key|joystick`, `savePrg`.
- **Gaps:** no step-out (emulate it with a temporary breakpoint on the return address read from the stack), no general C64 register write (only `cpu/makejmp`; UNVERIFIED), no endpoint to load `.dbg` (use `-pass -debuginfo`).
- **MCP modes:** `--mcp-server` / `--mcp-headless` (stdio JSON-RPC, ~35 `retro_*` tools; also starts the WS server), `--mcp-live [--host --port --path]` (bridges to a running instance's WS). Doc in repo: `docs/mcp/retrodebugger-mcp-skill.md`.
- **`-layout N` is parsed but ignored at HEAD.** Layouts are named workspaces now (e.g. Ctrl+Shift+F3 "Source Code", Ctrl+F3 "Debugger", Ctrl+Shift+F9 "Memory Debugger"). Select them via `--layouts-file` + the user's saved workspace.
- `-symbols` aliases `-vicesymbols`/`-vs`, and a `.labels` next to the PRG is auto-loaded. `-breakpoints` file syntax: `break xxxx`, `breakraster N`, `breakmem D018<=FF`, `breakvic`, `breakcia`, `breaknmi`, `setbkg`. **Unknown options are passed through to the VICE core** (`-ntsc`, `-pal`, …).
- **Signing:** "Apple Development" cert, not notarized, so `spctl` rejects it and the quarantine xattr is present. Same handling as VICE.
- PAL-only caveat: "Reset before PRG load from BASIC snapshot" works only for PAL. **Because this user targets NTSC, default to `-autojmp`/`-alwaysjmp` rather than the snapshot path.**
- Legacy: a FIFO named-pipe interface on macOS/Linux (spec docx in repo). Not planned.

## How RasterKick should treat it

1. **Launch backend** (milestone 1): build → `Retro Debugger -pass -prg out.prg -debuginfo out.dbg -symbols out.vs -breakpoints out.brk --layouts-file .rasterkick/layouts.dat [-c64u]`. Fully configurable args template.
2. **Live backend** (milestone 3): a WebSocket client implementing the same `DebugBackend` interface as the VICE binary-monitor client, so the VS Code debugger (DAP) works against either one. Raster-line breakpoints are a RetroDebugger strength; surface them as a custom breakpoint type.
3. **Auto-configure:** offer to flip `RunDebuggerServerWebSockets: true` in `settings.hjson` (with a backup, and only with the user's consent: it's another app's config).
