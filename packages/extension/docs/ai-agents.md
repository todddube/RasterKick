# AI agents

RasterKick works with the AI coding agent you already use. It does not include its own AI, and it never sends anything to an agent you did not pick.

Two pieces:

1. **MCP tools** that let an agent build your project, read its problems, look up symbols, the memory map and the C64's hardware, and drive the VS Code debugger you are looking at.
2. **✨ actions** in the editor and the debugger that hand a problem to your agent with the right context.

## MCP tools

**Build and code** (work with or without VS Code open):

| Tool                | What it does                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rk_project_info`   | The project: folder, main file and how it was chosen, output folder, NTSC/PAL, run target, and which tools were found.                                                |
| `rk_build`          | Builds with Kick Assembler and returns the problems (file, line, column, message; imported files included), the output files, the memory map and any `.print` output. |
| `rk_diagnostics`    | The Kick Assembler problems VS Code is showing right now, optionally for one file.                                                                                    |
| `rk_symbols`        | Where a label, constant or macro is defined (also in imported files), its qualified name (`player.x`), doc comment, assembled address, and its references.            |
| `rk_memory_map`     | Where the last build put everything: blocks, overlaps, blocks touching I/O / ROM / screen / stack, and free RAM.                                                      |
| `rk_hw_reference`   | VIC-II, SID and CIA registers by address (`$d020`), name (`EXTCOL`), chip or words (`raster`).                                                                        |
| `rk_explain_opcode` | What an instruction does, its flags, and every addressing mode with opcode, size and cycles.                                                                          |

The server also offers reference documents (MCP resources): `rasterkick://hardware/vic-ii`, `…/sid`, `…/cia1`, `…/cia2` and `…/opcodes`.

**Debugger** (need the project open in VS Code; they act on the session you see):

| Tool                 | What it does                                                                                                                                       | Changes something? |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `rk_debug_state`     | Running or stopped, why (breakpoint, step, CPU JAM), where (file:line, label), registers, call stack, disassembly at PC                            | no                 |
| `rk_peek`            | Up to 256 bytes of memory at an address or label                                                                                                   | no                 |
| `rk_screenshot`      | The C64 screen as an image (PNG), plus the text on it decoded from screen memory. Works while running                                              | no                 |
| `rk_vic_state`       | The VIC-II in plain words: mode, bank, addresses, colours, raster IRQ, sprites; plus the screen text                                               | no                 |
| `rk_disassemble`     | Instructions at an address or label, with labels and source lines                                                                                  | no                 |
| `rk_breakpoint`      | Sets or removes a breakpoint at a label, file:line or raster line, with an optional condition. You see it in VS Code.                              | yes                |
| `rk_step`            | Step over / into / out                                                                                                                             | yes                |
| `rk_continue`        | Run to the next breakpoint                                                                                                                         | yes                |
| `rk_pause`           | Pause the program                                                                                                                                  | yes                |
| `rk_run_until`       | Run until a label or address, a raster line, **text on the screen** ("GAME OVER"), or N frames; then stop and return the state                     | yes                |
| `rk_measure`         | Cycles from one label to another, with the share of the NTSC/PAL frame (badlines included). VICE: spans under one frame; RetroDebugger: any length | yes                |
| `rk_type`            | Type into the keyboard buffer (for programs that read keys through the KERNAL)                                                                     | yes                |
| `rk_debug_start`     | Build and start debugging in VICE (like F5)                                                                                                        | yes                |
| `rk_deploy_ultimate` | Build and send the program to your Ultimate (real hardware). **Always asks you**, whatever `ai.allowWrites` says                                   | yes                |

Tools that change something follow `rasterkick.ai.allowWrites`:

| Value           | Means                                                                       |
| --------------- | --------------------------------------------------------------------------- |
| `ask` (default) | VS Code asks you each time: **Allow**, **Allow Until Restart** or **Deny**. |
| `always`        | Agents may drive the debugger without asking.                               |
| `never`         | Agents may only read.                                                       |

The build and code tools take an optional `file`: any `.asm` file of the project. No tool edits your source; a build only writes to the output folder.

### Connecting an agent

| Agent                                                 | How                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Copilot (agent mode)                           | Nothing to do: RasterKick registers its tools with VS Code. Find "RasterKick" in the chat's tools picker.                                                                                                                                                                                                                                                                                                                                       |
| Claude Code                                           | Run **RasterKick: Connect an AI Agent (MCP)…** and pick Claude Code. With the `claude` CLI installed it runs `claude mcp add --scope local` for this project; otherwise it shows you a `.mcp.json` entry and writes it only when you agree. Restart Claude Code afterwards.                                                                                                                                                                     |
| OpenCode, Codex CLI, Gemini CLI                       | Same command, pick the agent. If its CLI is on your PATH, RasterKick runs its own `mcp add` for this project after showing you the command. Without the CLI: OpenCode and Gemini get an entry in `opencode.json` / `.gemini/settings.json` (after a preview); for Codex the `[mcp_servers.rasterkick]` entry is copied for you to add to `~/.codex/config.toml` (Codex reads a project's `.codex/config.toml` only when you trust the project). |
| Any other MCP agent (Grok Build, Cline, Kilo Code, …) | Same command, **Other agent**: copies the command line that starts the RasterKick MCP server (stdio). Add it to your agent as a stdio MCP server.                                                                                                                                                                                                                                                                                               |

The server script is copied to a stable place (`~/.config/rasterkick/mcp/rasterkick-mcp.mjs`, or under `%APPDATA%` on Windows), so agent configs keep working after extension updates. It runs on the Node.js built into VS Code; you don't need to install Node.

### With and without VS Code open

When the project is open in VS Code, the agent's tool calls go to that window through a local bridge: a build uses your settings and updates the Problems panel you are looking at. The bridge is a private socket, protected by a token in a file only your user can read.

With no VS Code window open, the server does the work itself, finding tools the same way RasterKick does (`C64_*` variables, the shared c64-agent-kit config, the usual install folders).

**RasterKick: Show Agent Tool Log** lists every tool call an agent made, with its time.

## Skills and the Claude Code plugin

The tools are more useful when the agent knows the C64 and how to use them. **RasterKick: Install Agent Skills / Plugin…** installs RasterKick's skills: `rasterkick-workflows` (fix a build, run and check the result, why did it crash, timing) and the [c64-agent-kit](https://github.com/todddube/c64-agent-kit) skills (Kick Assembler syntax, C64 hardware, a demo framework, code review, VICE debugging, disassembly).

| Choice             | What it does                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code plugin | `claude plugin install rasterkick` from this repository's marketplace: skills + the `rk_*` tools for every project, also without VS Code |
| `.github/skills`   | Copies the skills into this project for GitHub Copilot                                                                                   |
| `.agents/skills`   | … for OpenCode, Codex CLI, Gemini CLI, Grok Build                                                                                        |
| `.claude/skills`   | … for Claude Code without the plugin                                                                                                     |

Or in Claude Code directly:

```
/plugin install rasterkick --marketplace todddube/RasterKick
```

Without VS Code open, the plugin's tools still build, look up symbols and the memory map, and answer hardware questions; the debugger tools need the extension.

## ✨ Why did it crash?

When the debugger stops on a **CPU JAM** (the 6510 ran into a KIL opcode, usually after jumping into data), RasterKick offers **✨ Why did it crash?**. Your agent gets the stop, registers, call stack and the disassembly around PC, and is asked to find the cause with the debugger tools before changing any code.

**✨ Explain Current State** (in the debug toolbar while stopped, or the Command Palette) does the same for any stop.

## ✨ Fix with agent

Every Kick Assembler problem has a **✨ Fix with \<agent\>** quick fix (the light bulb, or ⌘. / Ctrl+.). It sends your agent:

- the error and its location;
- the lines around it (`rasterkick.ai.contextLines`, default 30);
- the project's main file and video standard;
- an instruction to change only what the error needs and to check the result with `rk_build`.

**RasterKick: Fix Build Errors with AI Agent** does the same for every Kick Assembler problem in the workspace (up to 10 in detail).

Where the prompt goes (`rasterkick.ai.agent`):

| Value         | Goes to                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `auto`        | The first one found: Claude Code, Copilot, OpenCode, Codex CLI, Gemini CLI, else the clipboard. |
| `claude-code` | The Claude Code panel, or the `claude` CLI in a terminal.                                       |
| `copilot`     | Copilot Chat in agent mode, filled in but not sent.                                             |
| `opencode`    | OpenCode in a terminal; the prompt is on the clipboard to paste.                                |
| `codex`       | Codex CLI in a terminal; the prompt is on the clipboard to paste.                               |
| `gemini`      | Gemini CLI in a terminal, started with the prompt (`gemini -i`).                                |
| `clipboard`   | Your clipboard, to paste into any agent.                                                        |

## Turning it off

- `rasterkick.ai.enabled: false` removes the ✨ actions and the MCP server.
- `rasterkick.ai.mcp.enabled: false` keeps ✨ actions but stops offering the MCP server and the bridge.
