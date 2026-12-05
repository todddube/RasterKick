# ADR-005: Positioning against existing C64 MCP servers: complement them, don't clone them

- **Status:** Proposed (2026-12-05)
- **Context:** [research/05](../../research/05-ai-prior-art-and-agent-ecosystem.md) §2–3

## Context

Since late 2025, several C64 MCP servers have appeared:

| Server                | What it covers                                                          | License         |
| --------------------- | ----------------------------------------------------------------------- | --------------- |
| **c64bridge**         | VICE and Ultimate, ~20 tool groups, frame profiling, actively developed | GPL-2           |
| **barryw/vice-mcp**   | 62 tools inside a VICE 3.10 fork (likely the VICE build on this Mac)    | GPL             |
| **RetroDebugger** MCP | the RD emulator's own tools                                             | license unclear |
| Regenerator 2000      | disassembly                                                             | n/a             |
| Ultimate64MCP         | Ultimate hardware                                                       | n/a             |

hayesmaker/c64-skills gives agents a headless KickAss test loop.

None of them is Kick Assembler-first, none is source-aware through `.dbg` and a language server, and none lives inside the editor's debug session.

## Decision

1. **RasterKick's MCP server focuses on what only an editor-integrated tool can do:**
   - KickAss build and diagnostics;
   - symbol, scope and rename knowledge;
   - `file:line` ↔ address mapping;
   - the **shared VS Code debug session**;
   - NTSC-first timing mapped to source;
   - Setup and consent.
2. **Generic emulator and hardware control** (screenshot, peek/poke, run-until, Ultimate deploy) is implemented in `core/` because the debugger needs it anyway, and is exposed as MCP tools with source-aware wrappers.
3. **Everything else is a companion** the user can tick. RasterKick never bundles or vendors GPL or unclear-licensed servers; it only writes their config entries, with consent.
4. Watch **c64bridge** as the reference for the agent-facing tool design (grouped tools, MCP Tasks, skills over MCP). Talk to its author about interop, e.g. c64bridge accepting KickAss `.dbg` for labels.

## Consequences

- RasterKick stays MIT and small.
- Users can mix servers. The two-writers-on-one-emulator risk is handled by default isolation and warnings.
- If c64bridge adds KickAss support, RasterKick's edge is still the editor integration (language server, DAP, settings UX).
