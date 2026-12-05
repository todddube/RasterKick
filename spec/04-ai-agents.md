# RasterKick: AI and agentic features

> Goal: AI helps with **writing, building, running, debugging and troubleshooting** C64 code, and **the user picks the agent**: Claude Code, OpenCode, Codex, GitHub Copilot, Gemini CLI, Grok Build (formerly Cursor), Cline / Kilo Code, or a local model. RasterKick doesn't compete with those agents. It gives every one of them the same hands (tools) and the same C64 brain (skills and context).

Status: **draft v0.2** (2026-12-05). Revised after the second review pass ([research/05](../research/05-ai-prior-art-and-agent-ecosystem.md)). Decision record: [ADR-004](adr/004-agent-agnostic-ai.md), positioning: [ADR-005](adr/005-positioning-vs-c64-mcp-servers.md).

**What changed in v0.2:**

- VS Code deprecated chat participants and `.vscode/mcp.json`, so the spec now uses an **Agent Plugin** and a workspace-root **`.mcp.json`**.
- MCP is the primary integration.
- Adapters were corrected for OpenCode 2.x, Codex, Gemini and Grok Build.
- Skills are installed into three folders.
- MCP Tasks handle long operations.
- Other C64 MCP servers can be added as companions.

## 1. Principle: tools + knowledge, agent of your choice

```
         ┌──────────────── the user's agent (pick one) ─────────────────┐
         │ Claude Code · OpenCode · Codex · Gemini CLI · Grok Build      │
         │ Copilot (VS Code agent mode) · Cline · Kilo Code · custom    │
         └──────────────┬────────────────────────────┬──────────────────┘
                        │ MCP (primary)              │ VS Code LM tools (editor-only extras)
              ┌─────────▼────────────────────────────▼─────────┐
              │      RasterKick MCP server  (one tool set)     │
              │ build · diagnostics · symbols · run · debug    │
              │ screenshot · timing · hardware docs · deploy   │
              └─────────┬──────────────────────────┬───────────┘
                core/ (same engine as F5/Ctrl+F5)  │
              VICE binmon ◄─┘          └─► RetroDebugger WS │ Ultimate REST
   + skills (.claude/skills · .github/skills · .agents/skills) + AGENTS.md
   + optional companion MCP servers (c64bridge, vice-mcp, RetroDebugger, Regenerator 2000)
```

| Layer                          | What                                                                                                                                                                                                                                                                                     | Works with                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **1. Tools** (the "hands")     | **RasterKick MCP server** (stdio, launched by the agent, bridged to the running VS Code window), registered for VS Code through `registerMcpServerDefinitionProvider`. Plus a few **LM tools** for things that only exist inside the editor (the live debug session, editor diagnostics) | every MCP-capable agent; Copilot gets both                |
| **2. Knowledge** (the "brain") | C64 **Agent Skills** (`SKILL.md`, from c64-agent-kit) + **`AGENTS.md`** project context + MCP **resources** (hardware docs, last build, labels)                                                                                                                                          | all agents (each reads at least one of the skill folders) |
| **3. UX** (the "buttons")      | ✨ actions in the editor, the debugger, Problems and the build output, handed to **the agent you picked** with context attached                                                                                                                                                          | all of the above                                          |

The key point: an agent talking to RasterKick uses **the exact same build, run and debug engine** as the human pressing F5.

### Where RasterKick differs from existing C64 MCP servers

Existing C64 MCP servers: c64bridge, barryw/vice-mcp, RetroDebugger MCP, Ultimate64MCP.

RasterKick's own advantages:

- **Kick Assembler first.** c64bridge assembles only ACME, ca65 and 64tass syntax.
- **Source-aware.** Tools speak `file:line`, labels and scopes through `.dbg` and the language server, not raw addresses.
- **Shares the human's session.** The agent sees and drives the same debug session, breakpoints and Problems list as you.
- **Language-server backed.** Symbols, references, rename and diagnostics come from the language server.
- **Inside VS Code.** Settings, Setup panel and ✨ buttons.

Where another server is better at something (c64bridge's SID/RAG/frame profiling, RetroDebugger's chip views), RasterKick **registers it as a companion** (§3.5) instead of reimplementing it.

## 2. Agent picker and adapters (`rasterkick.ai.agent`)

Each agent is a small adapter (`ai/agents/<name>.ts`) with these methods:

- `detect()`
- `configure(scope)`, which shows a **diff** and asks before writing
- `unconfigure()`
- `handOff(prompt, ctx)`
- `installSkills()`

| Agent                            | MCP registration RasterKick writes                                                                                                                                                      | Prompt hand-off                                                                                                                                                        | Context / skills                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Claude Code**                  | workspace-root **`.mcp.json`** → `mcpServers.rasterkick` with explicit `"type":"stdio"`                                                                                                 | 1. VS Code ext command `claude-vscode.sidebar.open {prompt}` (ext ≥ 2.1.330) → 2. URI `vscode://anthropic.claude-code/open?prompt=…` → 3. terminal `claude "<prompt>"` | `CLAUDE.md` containing `@AGENTS.md`; skills → `.claude/skills/` |
| **GitHub Copilot (VS Code)**     | provider API (automatic) **and** the same `.mcp.json` (Copilot's native format)                                                                                                         | `workbench.action.chat.open {query, mode:"agent", isPartialQuery:true, toolsInclude:[rasterkick tools]}` (internal command: try/catch, fall back to clipboard)         | AGENTS.md; skills → `.github/skills/`                           |
| **OpenCode**                     | `opencode.json` → **2.x:** `mcp.servers.rasterkick {type:"local", command:[…], environment, disabled:false}`; **1.x:** `mcp.rasterkick {…, enabled:true}` (adapter detects the version) | terminal `opencode run "<prompt>"` (or open the TUI and paste)                                                                                                         | AGENTS.md; skills → `.agents/skills/`                           |
| **Codex CLI**                    | project `.codex/config.toml` `[mcp_servers.rasterkick]` (**only honored for trusted projects**: the adapter says so), or `codex mcp add` / user `~/.codex/config.toml` with consent     | terminal `codex "<prompt>"` interactive; `codex exec` for the verify loop (`--sandbox workspace-write`; no `--full-auto`)                                              | AGENTS.md; skills → `.agents/skills/`                           |
| **Gemini CLI**                   | `.gemini/settings.json` → `mcpServers.rasterkick` (and `context.fileName: ["AGENTS.md","GEMINI.md"]`)                                                                                   | terminal `gemini -i "<prompt>"`                                                                                                                                        | skills → `.agents/skills/`                                      |
| **Grok Build (formerly Cursor)** | `.cursor/mcp.json` → `mcpServers`                                                                                                                                                       | no documented prefill: clipboard + open chat                                                                                                                           | skills → `.agents/skills/`                                      |
| **Cline / Kilo Code**            | their MCP settings file (format: **S9b**)                                                                                                                                               | clipboard                                                                                                                                                              | AGENTS.md                                                       |
| **Custom**                       | prints the stdio command for the user to register                                                                                                                                       | command template `${promptFile}`                                                                                                                                       | n/a                                                             |

- Several agents can be configured at once. One is the **default** for ✨ buttons; `RasterKick: Ask Agent…` picks one per action.
- **One `.mcp.json` serves Claude Code and Copilot.** The adapter writes only fields both accept: `type`, `command`, `args`, `env`.
- Every adapter is version-aware. Formats are re-verified each release (CI test against the docs snapshot in `test/agent-formats/`).

## 3. Tool set

Every tool is **read-only by default**. Tools marked ✎ change state and go through the safety gate (§6).

**Long-running tools** (marked ⏱) use **MCP Tasks** (protocol 2026-07-28; Claude Code ≥ 2.1.304 supports them), with a polling fallback for clients that don't. Images (screenshots, sprite renders) come back as MCP **image content** (and `LanguageModelDataPart.image` for LM tools).

### 3.1 Build and code

| Tool                                    | Does                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `rk_project_info`                       | project root, main file, outDir, video standard, backend, tool versions                                      |
| `rk_build`                              | build. Returns success, **structured** errors (file, line, col, message), memory map, size, segment overlaps |
| `rk_diagnostics`                        | current LSP diagnostics (file or workspace)                                                                  |
| `rk_symbols`                            | find a label/macro/const: definition, references, scope, address (from `.dbg`)                               |
| `rk_memory_map`                         | segments/blocks of the last build, free regions, overlaps with I/O, ROM, screen, charset                     |
| `rk_hw_reference` / `rk_explain_opcode` | VIC/SID/CIA register docs; cycles, flags, illegal opcodes                                                    |

### 3.2 Run and observe

| Tool                    | Does                                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rk_run` ✎              | run in the selected emulator (VICE / RetroDebugger)                                                                                                                                            |
| `rk_run_until` ✎⏱       | run until frame N, cycle N, **label**, raster line N, or **screen text appears**, then pause                                                                                                   |
| `rk_screenshot`         | image of the current frame. Also `as_text`: the screen RAM decoded to PETSCII text, so the agent can check output cheaply without looking at an image (idea from simen/vice-mcp and c64-ready) |
| `rk_peek` / `rk_poke` ✎ | memory, bank-aware, labels allowed as addresses                                                                                                                                                |
| `rk_registers`          | CPU registers + flags; decoded VIC-II state (mode, bank, pointers, sprites), with plain-English explanation                                                                                    |
| `rk_disassemble`        | around PC or a label, annotated with source lines                                                                                                                                              |
| `rk_cpu_history`        | last N instructions (VICE 3.10), mapped to `file:line`                                                                                                                                         |
| `rk_input` ✎            | keys / joystick, optionally scripted per frame (for testing games)                                                                                                                             |

### 3.3 Debug: shares the human's VS Code session

| Tool                                     | Does                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| `rk_debug_state`                         | is a session active? where it stopped (`file:line`, label) and why (breakpoint, JAM, step) |
| `rk_breakpoint` ✎                        | exec / raster line / memory read-write / condition; **appears in the VS Code gutter**      |
| `rk_step` / `rk_continue` / `rk_pause` ✎ | drives the active session; the human sees it move                                          |

### 3.4 Timing (NTSC-first) and deploy

| Tool                   | Does                                                                              |
| ---------------------- | --------------------------------------------------------------------------------- |
| `rk_cycle_count`       | static cycles for a range (page-cross and branch variants)                        |
| `rk_measure` ✎⏱        | measured cycles between two labels or breakpoints                                 |
| `rk_frame_budget`      | does this IRQ chain fit? NTSC 65×263 / PAL 63×312, with badlines                  |
| `rk_profile_frame` ⏱   | per-routine cycles for one frame (VICE 3.10 CPU history), mapped to source labels |
| `rk_deploy_ultimate` ✎ | `POST /v1/runners:run_prg`. **Asks the human every time**                         |

### 3.5 Companion MCP servers (optional, never bundled)

`RasterKick: Configure Agents` can **also** register these for the chosen agent. Each is a checkbox, off by default; RasterKick shows its license and whether it is detected.

| Companion                      | When it helps                                               | Note                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **RetroDebugger** `--mcp-live` | RD's own tool surface on the running instance               | stdio bridge to WS :3563                                                                                                                      |
| **barryw/vice-mcp**            | VICE with 62 in-process tools, `cycles.stopwatch`, coverage | the `-mcpserver` VICE build on this Mac; HTTP :6520 + token. **Port clash with `-remotemonitor` 6510 is not an issue on :6520, but check S8** |
| **c64bridge** (GPL-2)          | SID tools, RAG, Ultimate streams, multi-backend             | runs via `npx`; never vendored                                                                                                                |
| **Regenerator 2000**           | disassembly / reverse engineering                           | `--mcp-server-stdio`                                                                                                                          |
| **Ultimate64MCP**              | more hardware control                                       | Python                                                                                                                                        |

**Avoid two writers on one emulator:** while a RasterKick debug session owns an emulator, RasterKick warns if a companion is pointed at the same instance, and companions are launched against their own instances by default.

### 3.6 MCP resources (prompts are not relied on)

- Resources: `rasterkick://hardware/{vic-ii,sid,cia,memory-map,opcodes}`, `rasterkick://project/{last-build-log,labels,memory-map}`.
- The Copilot harness has **no MCP prompts picker**, so reusable workflows (`fix-build`, `why-crash`, `review`, `optimize-cycles`, `new-effect`) ship as **skills** and as ✨ actions, and optionally also as MCP prompts for clients that show them.

## 4. AI features in the UI

| Where                             | Action                                                                                                             | Context attached                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Problems / squiggle (code action) | **✨ Fix with agent**                                                                                              | error, ±30 lines, imports, KickAss version, directive docs                                                                                                |
| Build failed notification         | **✨ Explain build failure**                                                                                       | structured errors, build command, `KickAss.cfg`                                                                                                           |
| Debugger stopped on JAM / BRK     | **✨ Why did it crash?**                                                                                           | registers, CPU history mapped to source, disassembly, stack, memory map                                                                                   |
| Debug toolbar                     | **✨ Explain current state**                                                                                       | stop location, registers, VIC state, screenshot                                                                                                           |
| Editor selection                  | **✨ Explain** · **✨ Count cycles** · **✨ Optimize for NTSC budget** · **✨ Review** (c64-code-review checklist) | selection, labels, measured cycles                                                                                                                        |
| Command                           | **✨ New effect…** (raster bars, DYCP, scroller, multiplexer, music player)                                        | project conventions: RUN/STOP exit, NTSC-first, credit line                                                                                               |
| Command                           | **✨ Build-run-verify loop**                                                                                       | the agent iterates edit → `rk_build` → `rk_run_until` → `rk_screenshot`/`as_text` → compare to goal. Stops after N iterations; the human reviews the diff |
| Sprite/charset viewer             | **✨ Describe / convert**                                                                                          | bytes + decoded image                                                                                                                                     |

A status bar item `✨ Claude Code ● 3 tools` shows which agent is attached via MCP. Click it to open the **transparency log** (every tool call: tool, args, duration, result size).

## 5. Agent Plugin (replaces the chat participant)

VS Code deprecated chat participants: they don't work in the Copilot harness, which became the default; the Local harness is removed by Feb 2027. RasterKick therefore ships an **Agent Plugin**:

```
rasterkick-plugin/
├─ plugin.json              # Agent Plugins 1.0 schema
├─ .claude-plugin/plugin.json   # same plugin, Claude Code format (VS Code detects both)
├─ skills/                  # c64-kickassembler, c64-hardware, c64-vice-debugging, c64-code-review,
│                           # c64-demo-framework, rasterkick-workflows (fix-build, why-crash, verify-loop)
└─ mcp.json                 # → the RasterKick MCP server
```

- Inside VS Code it is offered by the extension. Outside, it can be installed in Claude Code (`/plugin`) and in any agent that reads Agent Plugins, **so RasterKick's AI layer also works for someone in a terminal with no VS Code open**. In that case the MCP server falls back to "headless core" mode: build, run, screenshot and peek, without the shared debug session.
- **No BYO-key chat of our own.** People who want a local or offline model use an agent that supports one (OpenCode, Cline, Kilo Code and Gemini CLI all support custom providers, including Ollama). This removes the API-key handling and model-picking code from RasterKick.

## 6. Safety and trust

| Rule                       | Detail                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Read-only by default**   | ✎ tools follow `rasterkick.ai.allowWrites` (default `"ask"`). LM tools use `prepareInvocation` → `confirmationMessages`; MCP tools use **elicitation** where the client supports it, else the setting                 |
| **Workspace-scoped**       | no tool takes a path outside the workspace folders; **no shell/exec tool**                                                                                                                                            |
| **No silent config edits** | every adapter write (`.mcp.json`, `opencode.json`, `.codex/config.toml`, `.gemini/settings.json`, RD `settings.hjson`) shows a diff and asks. Global files get a `.bak`                                               |
| **Hardware**               | `rk_deploy_ultimate` and `rk_poke` against the Ultimate are confirmed **every time**                                                                                                                                  |
| **Emulator isolation**     | agent-launched emulators use `vice.isolatedConfig` and their own monitor port. An agent drives the human's session only when one is active and `ai.shareDebugSession` is on (default on, with a status-bar indicator) |
| **Bridge security**        | the stdio MCP process reaches the VS Code window over a **local socket / named pipe** with a per-window random token in `~/.config/rasterkick/bridge/<hash>.json` (0600). Loopback only; no HTTP listener by default  |
| **Untrusted text**         | build logs, source comments and disassembly passed to agents are framed as data                                                                                                                                       |
| **Transparency**           | output channel "RasterKick: Agent" logs every call                                                                                                                                                                    |
| **Off switch**             | `rasterkick.ai.enabled: false` removes all AI UI and stops the server                                                                                                                                                 |
| **Privacy**                | RasterKick itself sends nothing over the network (except the Ultimate deploy you trigger). Prompts go only to the agent the user picked                                                                               |

## 7. Knowledge packaging

- **Source of truth:** the skills live in **c64-agent-kit**. RasterKick pins a kit version (S10) and ships it in the Agent Plugin.
- `RasterKick: Install C64 Skills` writes to **all three** locations, because no single folder is read by every agent:

  | Folder            | Read by                             |
  | ----------------- | ----------------------------------- |
  | `.claude/skills/` | Claude Code                         |
  | `.github/skills/` | Copilot harness                     |
  | `.agents/skills/` | Codex, Gemini, OpenCode, Grok Build |

  It uses symlinks where possible, copies otherwise (Windows). The folder name must equal the frontmatter `name`.

- `RasterKick: Generate AGENTS.md` writes project context from `rasterkick.json`: build command, NTSC-first rule, RUN/STOP rule, include paths, available tools. It also writes a `CLAUDE.md` containing `@AGENTS.md`, because Claude Code ignores AGENTS.md once a CLAUDE.md exists. If `CLAUDE.md` already exists (C64-Projects has one), it only **offers to add** the `@AGENTS.md` line. For Gemini it sets `context.fileName`.
- `c64-agent-kit`'s `c64.py` and RasterKick read the same tool config (G1).

## 8. Settings (`rasterkick.ai.*`)

| Key                           | Default      | Notes                                                                                  |
| ----------------------------- | ------------ | -------------------------------------------------------------------------------------- |
| `ai.enabled`                  | `true`       | master switch                                                                          |
| `ai.agent`                    | `"auto"`     | first detected: claude-code, copilot, opencode, codex, gemini, grok-build, cline, kilo |
| `ai.agents`                   | `{}`         | per-agent overrides, e.g. `{ "opencode": { "command": "opencode" } }`                  |
| `ai.mcp.enabled`              | `true`       | run/register the RasterKick MCP server                                                 |
| `ai.mcp.registerFor`          | `["vscode"]` | which agents' config files to write (each one confirmed)                               |
| `ai.companions`               | `[]`         | `["retrodebugger","vice-mcp","c64bridge","regenerator2000","ultimate64mcp"]`           |
| `ai.allowWrites`              | `"ask"`      | `ask` / `session` / `always` / `never`                                                 |
| `ai.shareDebugSession`        | `true`       | agents may drive the active VS Code debug session                                      |
| `ai.verifyLoop.maxIterations` | `5`          |                                                                                        |
| `ai.contextLines`             | `30`         |                                                                                        |
| `ai.screenshotFormat`         | `"both"`     | `image` / `text` / `both`                                                              |

Removed in v0.2: `ai.builtin.*` (no own chat participant or BYO key) and `ai.mcp.transport` (stdio + local bridge only; HTTP may come later).

## 9. Milestones (also in the [roadmap](03-roadmap.md))

| M     | AI scope                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 ✅ | MCP server (stdio + bridge, headless fallback) with `rk_project_info`, `rk_build`, `rk_diagnostics`; `registerMcpServerDefinitionProvider` (VS Code's own runtime as Node); Claude Code (`claude mcp add --scope local`, else `.mcp.json`) + Copilot (automatic); ✨ Fix with agent; transparency log. Settings: `ai.enabled`, `ai.agent` (`auto`/`claude-code`/`copilot`/`clipboard`), `ai.contextLines`, `ai.mcp.enabled` |
| M2    | symbols / memory-map / hardware tools + resources; debug tools (VICE) sharing the session; LM tools for the debug session; ✨ Why did it crash?; OpenCode + Codex + Gemini adapters                                                                                                                                                                                                                                         |
| M3    | screenshot (image + text), run_until (Tasks), measure, input; RetroDebugger routing; Agent Plugin + skills installer + AGENTS.md generator; companions; Grok Build / Cline / Kilo adapters                                                                                                                                                                                                                                  |
| M4    | build-run-verify loop, profile_frame, frame_budget; transparency panel; MCPJam-based eval suite in CI; optional headless test-runner backend (S12)                                                                                                                                                                                                                                                                          |

## 10. Open questions

- Cline and Kilo Code MCP config formats (S9b).
- Is Copilot's `workbench.action.chat.open` honored under the Copilot harness? (S9c)
- Does Claude Code tolerate extra fields in a shared `.mcp.json`? The adapter writes only common fields until this is confirmed.
- Is a headless test runner worth adding for agents? Candidates: c64-ready from hayesmaker/c64-skills, or VICE `-console -warp`. (S12)
