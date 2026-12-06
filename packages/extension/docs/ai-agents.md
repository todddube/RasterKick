# AI agents

RasterKick works with the AI coding agent you already use. It does not include its own AI, and it never sends anything to an agent you did not pick.

Two pieces:

1. **MCP tools** that let an agent build your project and read its problems.
2. **✨ actions** in the editor that hand a problem to your agent with the right context.

## MCP tools

| Tool              | What it does                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rk_project_info` | The project: folder, main file and how it was chosen, output folder, NTSC/PAL, run target, and which tools were found.                                                |
| `rk_build`        | Builds with Kick Assembler and returns the problems (file, line, column, message; imported files included), the output files, the memory map and any `.print` output. |
| `rk_diagnostics`  | The Kick Assembler problems VS Code is showing right now, optionally for one file.                                                                                    |

Every tool takes an optional `file`: any `.asm` file of the project. The tools only read your files, and a build only writes to the output folder.

### Connecting an agent

| Agent                                                       | How                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Copilot (agent mode)                                 | Nothing to do: RasterKick registers its tools with VS Code. Find "RasterKick" in the chat's tools picker.                                                                                                                                                                   |
| Claude Code                                                 | Run **RasterKick: Connect an AI Agent (MCP)…** and pick Claude Code. With the `claude` CLI installed it runs `claude mcp add --scope local` for this project; otherwise it shows you a `.mcp.json` entry and writes it only when you agree. Restart Claude Code afterwards. |
| Any other MCP agent (OpenCode, Codex, Gemini CLI, Cline, …) | Same command, **Other agent**: copies the command line that starts the RasterKick MCP server (stdio). Add it to your agent as a stdio MCP server.                                                                                                                           |

The server script is copied to a stable place (`~/.config/rasterkick/mcp/rasterkick-mcp.mjs`, or under `%APPDATA%` on Windows), so agent configs keep working after extension updates. It runs on the Node.js built into VS Code; you don't need to install Node.

### With and without VS Code open

When the project is open in VS Code, the agent's tool calls go to that window through a local bridge: a build uses your settings and updates the Problems panel you are looking at. The bridge is a private socket, protected by a token in a file only your user can read.

With no VS Code window open, the server does the work itself, finding tools the same way RasterKick does (`C64_*` variables, the shared c64-agent-kit config, the usual install folders).

**RasterKick: Show Agent Tool Log** lists every tool call an agent made, with its time.

## ✨ Fix with agent

Every Kick Assembler problem has a **✨ Fix with \<agent\>** quick fix (the light bulb, or ⌘. / Ctrl+.). It sends your agent:

- the error and its location;
- the lines around it (`rasterkick.ai.contextLines`, default 30);
- the project's main file and video standard;
- an instruction to change only what the error needs and to check the result with `rk_build`.

**RasterKick: Fix Build Errors with AI Agent** does the same for every Kick Assembler problem in the workspace (up to 10 in detail).

Where the prompt goes (`rasterkick.ai.agent`):

| Value         | Goes to                                                   |
| ------------- | --------------------------------------------------------- |
| `auto`        | Claude Code if found, else Copilot, else the clipboard.   |
| `claude-code` | The Claude Code panel, or the `claude` CLI in a terminal. |
| `copilot`     | Copilot Chat in agent mode, filled in but not sent.       |
| `clipboard`   | Your clipboard, to paste into any agent.                  |

## Turning it off

- `rasterkick.ai.enabled: false` removes the ✨ actions and the MCP server.
- `rasterkick.ai.mcp.enabled: false` keeps ✨ actions but stops offering the MCP server and the bridge.
