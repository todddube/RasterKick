# Changelog

## 0.0.1 (unreleased)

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
