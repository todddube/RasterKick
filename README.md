# RasterKick

**Kick Assembler + VICE + RetroDebugger + your AI agent, in VS Code.** A C64 development extension with a real language server, one debugger that works against VICE *or* RetroDebugger, NTSC-first timing tools, deploy to the Ultimate, and an agent-agnostic AI layer (Claude Code, OpenCode, Codex, Copilot, …) that can build, run, debug and *see* the C64 screen. All configured from a visual Setup panel.

> Status: **research and spec** (2026-12-05). No code yet. By RetroDubTRVA.

## Why

The existing extensions split the job:
- `paulhocker` edits Kick Assembler well but can't debug.
- `rosc.vs64` debugs in VICE but treats Kick Assembler as an afterthought.
- `sanmont.kickass-studio` did both but is abandoned.
- The installed `captainjinx.kickass-c64` only launches the emulator.

Nobody integrates RetroDebugger beyond "launch it", and nobody does NTSC/PAL timing or Ultimate deploy. Details: [research/02](research/02-marketplace-survey.md).

## Docs

| | |
|---|---|
| **Research** | |
| [01: Installed toolchain and extensions](research/01-installed-toolchain-and-extensions.md) | what's on this Mac, how `kickass-c64` works, settings.json leftovers |
| [02: Marketplace survey](research/02-marketplace-survey.md) | every C64/KickAss/VICE extension compared, gaps, name check |
| [03: Technical feasibility](research/03-technical-feasibility.md) | VICE binary monitor, KickAss `.dbg`/asminfo formats, DAP references, licensing, macOS gotchas |
| [04: RetroDebugger](research/04-retrodebugger.md) | CLI, WebSocket API, MCP server, layouts, `-pass` |
| [05: AI prior art and agent ecosystem](research/05-ai-prior-art-and-agent-ecosystem.md) | Product Hunt, C64 MCP servers (c64bridge, vice-mcp, …), C64 skills, VS Code AI platform changes, agent config formats, Ultimate REST API |
| [samples/](research/samples/) | real KickAss 5.25 outputs (`.dbg`, `.vs`, asminfo) + VICE monitor probe scripts |
| **Spec** | |
| [00: Product spec](spec/00-product-spec.md) | goals, features (ids + priorities), backend matrix |
| [01: Architecture](spec/01-architecture.md) | packages, `DebugBackend` interface, source map, LSP, process handling |
| [02: Configuration](spec/02-configuration.md) | every setting (incl. RetroDebugger), launch.json, `rasterkick.json`, commands |
| [03: Roadmap](spec/03-roadmap.md) | spikes S1–S13, milestones M0–M4, risks |
| [04: AI and agents](spec/04-ai-agents.md) | MCP-first tool set, agent picker (Claude Code, Copilot, OpenCode, Codex, Gemini, Grok Build, Cline, Kilo), Agent Plugin, companions, ✨ actions, safety |
| [05: Settings experience](spec/05-settings-experience.md) | Setup panel, live validation, import from other extensions, quick switches |
| [ADR-001](spec/adr/001-build-from-scratch.md) / [002](spec/adr/002-debug-backends.md) / [003](spec/adr/003-name-and-ids.md) / [004](spec/adr/004-agent-agnostic-ai.md) / [005](spec/adr/005-positioning-vs-c64-mcp-servers.md) | build vs fork; two backends; naming; agent-agnostic AI; positioning vs C64 MCP servers |

## Related

- [`c64-agent-kit`](../c64-agent-kit): agent skills + `c64.py`. RasterKick shares its tool config.
- [`C64-Projects`](../C64-Projects): the real-world test corpus.
