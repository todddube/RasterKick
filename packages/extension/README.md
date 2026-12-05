# RasterKick

**Kick Assembler + VICE + RetroDebugger + your AI agent, in VS Code.**

> **Preview (M0 scaffold).** This build only registers the Kick Assembler language and a status bar item. Build/run arrive in M1, the language server and VICE debugger in M2. See the [roadmap](https://github.com/todddube/RasterKick/blob/main/spec/03-roadmap.md).

Planned:

- Kick Assembler language server: errors as you type, go-to-definition, references, **rename**, completion, hover.
- One debugger, two emulators: **VICE** (binary monitor) or **RetroDebugger** (WebSocket), switchable with one setting.
- NTSC-first raster/cycle timing views; VIC-II and screen panels.
- Send to Ultimate II+ / Ultimate 64 / C64 Ultimate.
- Agent-agnostic AI: Claude Code, Copilot, OpenCode, Codex, Gemini CLI, Grok Build, Cline, Kilo Code, all through one MCP tool set.
- Visual Setup panel: auto-detect tools, live path validation, per-OS paths.

Spec and research: <https://github.com/todddube/RasterKick>

## Language id

RasterKick registers its own language id **`kickass`** for `.asm`, `.inc` and `.s`. If another Kick Assembler extension is installed, VS Code may pick its language for these files; use _Change Language Mode → Kick Assembler (RasterKick)_ or disable the other extension for the workspace.

MIT licensed. By RetroDubTRVA.
