# RasterKick

![RasterKick](packages/extension/images/banner.png)

**Kick Assembler + VICE + RetroDebugger + your AI agent, in VS Code.** A C64 development extension with a real language server, one debugger that works against VICE _or_ RetroDebugger, NTSC-first timing tools, deploy to the Ultimate, and an agent-agnostic AI layer (Claude Code, OpenCode, Codex, Copilot, …) that can build, run, debug and _see_ the C64 screen. All configured from a visual Setup panel.

> Status: **M1–M3 done.** M3 added: debugging in VICE or RetroDebugger (raster breakpoints, C64 screen and VIC-II view), Send to Ultimate, post-build steps, the memory map, agent tools to run, check and measure, and a Claude Code plugin. Next: M4 (timing tools, polish, 1.0). By RetroDubTRVA.
>
> **Try it:** [`examples/`](examples/) has a raster-bar demo and a crash demo with a guided tour of every feature.
>
> **Claude Code:** `/plugin install rasterkick --marketplace todddube/RasterKick` (C64 tools + skills; [agent plugin](packages/agent-plugin/)).
>
> **Using it?** Start with the [user guide](packages/extension/docs/getting-started.md): [settings](packages/extension/docs/settings.md), [editing](packages/extension/docs/editing.md), [running](packages/extension/docs/running.md), [debugging](packages/extension/docs/debugging.md), [AI agents](packages/extension/docs/ai-agents.md), [troubleshooting](packages/extension/docs/troubleshooting.md).

## Why

The existing extensions split the job:

- `paulhocker` edits Kick Assembler well but can't debug.
- `rosc.vs64` debugs in VICE but treats Kick Assembler as an afterthought.
- `sanmont.kickass-studio` did both but is abandoned.
- The installed `captainjinx.kickass-c64` only launches the emulator.

Nobody integrates RetroDebugger beyond "launch it", and nobody does NTSC/PAL timing or Ultimate deploy. Details: [research/02](research/02-marketplace-survey.md).

## Docs

|                                                                                                                                                                                                                                |                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Research**                                                                                                                                                                                                                   |                                                                                                                                                         |
| [01: Installed toolchain and extensions](research/01-installed-toolchain-and-extensions.md)                                                                                                                                    | what's on this Mac, how `kickass-c64` works, settings.json leftovers                                                                                    |
| [02: Marketplace survey](research/02-marketplace-survey.md)                                                                                                                                                                    | every C64/KickAss/VICE extension compared, gaps, name check                                                                                             |
| [03: Technical feasibility](research/03-technical-feasibility.md)                                                                                                                                                              | VICE binary monitor, KickAss `.dbg`/asminfo formats, DAP references, licensing, macOS gotchas                                                           |
| [04: RetroDebugger](research/04-retrodebugger.md)                                                                                                                                                                              | CLI, WebSocket API, MCP server, layouts, `-pass`                                                                                                        |
| [05: AI prior art and agent ecosystem](research/05-ai-prior-art-and-agent-ecosystem.md)                                                                                                                                        | Product Hunt, C64 MCP servers (c64bridge, vice-mcp, …), C64 skills, VS Code AI platform changes, agent config formats, Ultimate REST API                |
| [samples/](research/samples/)                                                                                                                                                                                                  | real KickAss 5.25 outputs (`.dbg`, `.vs`, asminfo) + VICE monitor probe scripts                                                                         |
| **Spec**                                                                                                                                                                                                                       |                                                                                                                                                         |
| [00: Product spec](spec/00-product-spec.md)                                                                                                                                                                                    | goals, features (ids + priorities), backend matrix                                                                                                      |
| [01: Architecture](spec/01-architecture.md)                                                                                                                                                                                    | packages, `DebugBackend` interface, source map, LSP, process handling                                                                                   |
| [02: Configuration](spec/02-configuration.md)                                                                                                                                                                                  | every setting (incl. RetroDebugger), launch.json, `rasterkick.json`, commands                                                                           |
| [03: Roadmap](spec/03-roadmap.md)                                                                                                                                                                                              | spikes S1–S13, milestones M0–M4, risks                                                                                                                  |
| [04: AI and agents](spec/04-ai-agents.md)                                                                                                                                                                                      | MCP-first tool set, agent picker (Claude Code, Copilot, OpenCode, Codex, Gemini, Grok Build, Cline, Kilo), Agent Plugin, companions, ✨ actions, safety |
| [05: Settings experience](spec/05-settings-experience.md)                                                                                                                                                                      | Setup panel, live validation, import from other extensions, quick switches                                                                              |
| [ADR-001](spec/adr/001-build-from-scratch.md) / [002](spec/adr/002-debug-backends.md) / [003](spec/adr/003-name-and-ids.md) / [004](spec/adr/004-agent-agnostic-ai.md) / [005](spec/adr/005-positioning-vs-c64-mcp-servers.md) | build vs fork; two backends; naming; agent-agnostic AI; positioning vs C64 MCP servers                                                                  |

## Development

Status: **M1–M3 done** ([status](spec/03-roadmap.md)). Next: M4.

```
packages/
├─ core/        # @rasterkick/core: no vscode dependency (toolchain, KickAss build + .dbg/asminfo,
│               #   launchers, VICE binary monitor client, 6502 disassembler, Kick Assembler
│               #   parser + symbol index, C64 register/opcode data, agent bridge protocol)
├─ agent-plugin/     # Claude Code plugin: skills + the MCP server bundle (generated parts: scripts/sync-agent-plugin.mjs)
├─ language-server/  # LSP over core: definition, references, rename, hover, completion (dist/server.js)
└─ extension/   # the VS Code extension: commands, Setup webview, debug adapter (src/debug),
                #   MCP server (dist/mcp.mjs), user docs (docs/, shipped in the VSIX)
```

Further packages (mcp-server, agent-plugin; the debug adapter moves to its own package when RetroDebugger joins it) are added in the milestones that need them ([roadmap](spec/03-roadmap.md)).

```sh
npm install
npm run check            # format check, lint, typecheck, unit tests, build
npm run test:extension   # downloads VS Code and runs the smoke tests
npm run test:e2e         # same, plus real VICE / RetroDebugger: build, run, F5 debug, the sidebar
npm run test:live        # unit tests plus live VICE / RetroDebugger debugger tests (run one file at a time)
npm run package          # dist/rasterkick.vsix
```

To install the build you just made: `code --install-extension dist/rasterkick.vsix --force`, then reload the window. Releases and versioning: [RELEASING.md](RELEASING.md).

Screenshots for the docs come from a real session: launch an Extension Development Host with `RASTERKICK_DEMO=run` (or `collapsed`) set; it opens the sidebar, builds and runs the open file, and nothing else. It does nothing when the variable is unset.

To debug the extension, open the repo in VS Code and run **Run RasterKick (Extension Development Host)** (F5).

Requires Node 20+. CI runs on macOS, Windows and Linux.

## Related

- [`c64-agent-kit`](../c64-agent-kit): agent skills + `c64.py`. RasterKick shares its tool config.
- [`C64-Projects`](../C64-Projects): the real-world test corpus.
