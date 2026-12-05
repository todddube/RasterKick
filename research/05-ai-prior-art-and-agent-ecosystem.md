# 05: AI prior art and the agent ecosystem (second review pass, 2026-12-05)

Sources: Product Hunt (via its MCP), the GitHub API, npm, VS Marketplace / Open VSX APIs, and official docs (vscode-docs repo + vscode.d.ts on `main` = 1.150, code.claude.com, opencode.ai, learn.chatgpt.com for Codex, the gemini-cli repo, docs.grok.com, 1541u-documentation + the GideonZ OpenAPI YAML). UNVERIFIED = not confirmed.

## 1. Product Hunt

- **No C64 / 6502 / Kick Assembler developer tool has launched on Product Hunt**, with or without AI. The space is open. Retro dev products on PH are fantasy consoles (TIC-80, Pixel Vision 8), GB Studio, LOWRES Coder, and DiscoRunner (Apple II, 2016).
- **Analogues worth studying** (same pattern: agent + simulated hardware):
  - **Chiplab** (veecle.ai, 2026-08): "Test firmware on a virtual chip with no hardware needed", exposed **over MCP to any agent** (Cursor, Claude Code, VS Code). This is the closest conceptual match to RasterKick's "agent runs it in VICE and looks at the screen" loop.
  - **Embedist** (2026-04, open source): an "AI-native embedded development environment".
  - **Devlop AI** (2026-02): AI IDE that writes and **flashes** STM32 firmware. Analogue to our Ultimate deploy.
- **More agents users may pick** (beyond the original list): **Cline** (VS Code extension + CLI + SDK), **Kilo Code** (VS Code/JetBrains), **Google Antigravity** (IDE + extensions; see the c64u-antigravity-bridge below). All are MCP clients.
- **Tooling for us:** **MCPJam** / **MCP Playground** (open source) to test and evaluate the RasterKick MCP server in CI.

## 2. C64 / VICE / 6502 MCP servers (GitHub, npm)

| Project | ★ / activity / license | Transport | Target | Notes |
|---|---|---|---|---|
| **chrisgleissner/c64bridge** (npm `c64bridge` 1.7.2) | 53 / **released 2026-12-05** / **GPL-2.0** | stdio (`npx -y c64bridge@latest`), opt. HTTP | VICE binary monitor (can launch VICE) **and** Ultimate REST (`C64_MODE=vice\|c64u\|u2`) | ~20 grouped tools: program (run_prg/crt, `upload_run_asm` with **ACME/ca65/64tass syntax only, no KickAss**), debug (checkpoints, step, **`profile_frame`** per-routine cycles via VICE 3.10 CPU history), memory, graphics capture/record, SID, disk, drive, input, test, RAG; MCP Tasks; skills. **Closest competitor** for the agent part |
| **barryw/vice-mcp** (VICE 3.10 fork) | 8 / 2026-11-14 / GPL (VICE) | Streamable HTTP `127.0.0.1:6520/mcp`, Bearer token | in-process VICE | 62 tools incl. run_until, coverage, `cycles.stopwatch`, screenshot, **`symbols.load` reads KickAss `.sym`**. Binaries: macOS arm64, Linux, Windows headless. **This is almost certainly the `-mcpserver` VICE build on this Mac** (resolves S8) |
| barryw/ViceMCP | 7 / 2025-12 / MIT | stdio (.NET AOT) | binary monitor | older sibling |
| simen/vice-mcp | 1 / 2025-12 | stdio (Node) | binary monitor | "semantic" output (screen as text, explained VIC state): a good idea to copy |
| tonyfruzza/vice-mcp-server, npm `cbm-mcp` | tiny | stdio | VICE **text** monitor | n/a |
| cliffhall/mcp-c64 | 17 / 2025-08 | stdio | shells out to 64tass/petcat/x64sc | stale |
| **mbosschaart/Ultimate64MCP** | 22 / 2025-12 / MIT | stdio/SSE (Python) | Ultimate REST | 37 tools (run PRG, mount, memory, config) |
| asteng88/c64u-antigravity-bridge | 4 / 2026-11 / MIT | MCP + TUI | C64U/U64 | AI prompt bar in a C64-style IDE |
| **Regenerator 2000** | 167 / 2026-12-05 / Apache-2.0 | `--mcp-server` HTTP :3000 or `--mcp-server-stdio` | disassembler (+ VICE debugger) | disassembly/symbol/xref tools + skills |
| **RetroDebugger** | 337 / 2026-12-01 / unclear | `--mcp-server`/`--mcp-headless` (stdio), `--mcp-live` → bridge to running WS :3563 | in-process | `retro_*` tools; VIC/SID/CIA/1541 only via WS, not MCP |
| GrantMeStrength/6502MCP, MAME MCPs | tiny | n/a | n/a | not C64-specific / not inspected |

## 3. AI-assisted C64 tooling and skills

- **hayesmaker/c64-skills** (11★, 2026-11, MIT): SKILL.md skills built around **Kick Assembler** + the **c64-ready** headless emulator (npm `c64-ready`). Frame-exact runs, scripted joystick, screenshots, **stop-at-label from KickAss symbols**, wait-for-text assertions. **Most similar to RasterKick's agent loop.** Worth evaluating as an optional fast headless "test runner" backend for agents (S12).
- **dexmac221/C64AIToolChain** (30★, 2026-12-05, MIT): a creative benchmark for agents (cc65, socket-driven emulator, VLM screenshot checks). Useful as an **evaluation harness** idea.
- Baselines: **todddube/c64-agent-kit** (ours), sunsided/6502-skills.
- **No Kick Assembler VS Code extension registers LM tools or an MCP server.** Of the Marketplace extensions, only `sungbin.fcdev` (NES) advertises any Copilot hook.

## 4. New / updated C64 VS Code extensions (since research 02)

highbyte.dotnet-6502-debugger 0.4.1 (2026-11-30), **8bitworkshop.8bitworkshop** 0.1.1 (NES/Atari/C64 build-run-debug), datatrash.mos 0.0.23, lukka.c64jasm-devtools, corklang.cork-lang, JMP-EA31.sane-trse, zsolt-tarczali.vma-assembler + **zstarczali/r65** (a **KickAss-5.25-compatible assembler in Rust**, 2026-11: a possible fast diagnostics engine later, S13), **froogle/tree-sitter-kickass** (Helix grammar, 2026-12-02: a possible grammar/parser source). vs64's Marketplace listing is still 2.6.2; GitHub is at 2.8.3, with no AI features.

## 5. VS Code AI platform: facts that changed the spec

| Fact | Consequence |
|---|---|
| Chat now runs through a **Copilot harness** by default; the **Local harness is deprecated and removed by Feb 2027**. Other harnesses: Claude (Agent SDK), Codex | Design for the Copilot harness |
| **Chat participants are deprecated** and not supported in the Copilot harness. Replacement: **Agent Plugins** (`plugin.json` + `skills/` + MCP config; Agent Plugins 1.0 schema; VS Code also detects `.claude-plugin/plugin.json`) | Drop `@rasterkick`; ship an agent plugin |
| `vscode.lm.registerMcpServerDefinitionProvider` is stable since **1.101**; the `when` clause since **1.105**. Definitions are **forwarded to Copilot-harness sessions only if complete and noninteractive** (no `${input:}`, no resolver prompts) | Register a static stdio definition; `engines.vscode >= 1.105` |
| `vscode.lm.registerTool` is stable; results can include images (`LanguageModelDataPart.image`). Tools work only while an editor window with the extension runs | Keep LM tools secondary, for editor-only things (debug session, diagnostics) |
| **`.vscode/mcp.json` is deprecated.** The native format is the workspace-root **`.mcp.json`** with `mcpServers` (same file and key as Claude Code); per user: `~/.copilot/mcp-config.json`. The Copilot harness has **no MCP prompts picker** (skills are recommended instead) | One `.mcp.json` serves Copilot + Claude Code. Don't rely on MCP prompts; ship skills |
| `workbench.action.chat.open {query, mode:'agent', isPartialQuery, toolsInclude}` opens chat with a prefilled prompt (internal command, may change) | Copilot hand-off, wrapped in try/catch |
| Skill dirs by harness: Copilot `.github/skills/`, Claude `.claude/skills/`, Codex `.agents/skills/`. The folder name must equal the frontmatter `name` | The skills installer writes all three |
| Webview UI Toolkit is archived. Use **@vscode-elements/elements 2.5.1** + `@vscode/codicons` | Resolves S11 |

## 6. Agent config / hand-off facts (resolves most of S9)

| Agent | MCP config | Prompt hand-off | Context / skills |
|---|---|---|---|
| **Claude Code** | `.mcp.json` → `mcpServers.<n>` with **explicit `"type":"stdio"`**; `${VAR:-default}` expansion; or `claude mcp add -s project` | VS Code ext: command **`claude-vscode.sidebar.open {prompt}`** (v2.1.330+) or URI `vscode://anthropic.claude-code/open?prompt=…`; CLI: `claude "…"` / `claude -p` | `CLAUDE.md` (reads AGENTS.md only via `@AGENTS.md` import); skills `.claude/skills/`. Supports MCP Tasks ≥ 2.1.304 |
| **OpenCode 2.x** | `opencode.json` → **`mcp.servers.<n>`** `{type:"local", command:[…], environment, disabled:false}` (v1 used `mcp.<n>` + `enabled`: detect the version) | `opencode run "…"` | AGENTS.md (falls back to CLAUDE.md); skills `.opencode/skills`, `.claude/skills`, `.agents/skills` |
| **Codex CLI** | `.codex/config.toml` (**trusted projects only**) or `~/.codex/config.toml` → `[mcp_servers.<n>]`; `codex mcp add` | `codex exec "…"` (`--full-auto` removed; use `--sandbox workspace-write`) | AGENTS.md; skills `.agents/skills` |
| **Gemini CLI** | `.gemini/settings.json` → `mcpServers` (`httpUrl` = streamable HTTP, `url` = SSE) | `gemini -i "…"` | `GEMINI.md` by default; set `context.fileName` to include AGENTS.md; skills `.agents/skills` |
| **Grok Build (formerly Cursor, renamed 2026-11-30)** | `.cursor/mcp.json` → `mcpServers` | no documented prefill (UNVERIFIED) → clipboard | skills `.agents/skills`, `.cursor/skills`, `.claude/skills` |
| **Copilot (VS Code)** | `.mcp.json` / provider API | `workbench.action.chat.open` | `.github/skills/`, AGENTS.md |
| **Cline / Kilo Code** | their own MCP settings (UNVERIFIED format) | n/a | UNVERIFIED (S9b) |

**The common denominator for skills is `.agents/skills`** (Codex, Gemini, OpenCode, Grok Build, VS Code Local), but **Claude Code and the Copilot harness don't read it**, hence three install targets.

## 7. Ultimate REST API (resolves S6 on paper)

- Base `/v1/…`. `GET /v1/version`, `GET /v1/info` (firmware/FPGA/core).
- **Upload + run:** `POST /v1/runners:run_prg` with body `application/octet-stream`. `PUT …:run_prg?file=<device path>` runs a file already on the device. Also `load_prg`, `run_crt`, `sidplay`.
- Machine: `PUT machine:reset|reboot|pause|resume`, `machine:readmem?address=&length=`, `machine:writemem` (≤128 bytes via PUT, or POST binary). U64-only: `debugreg`, `input`, `streams`, `poweroff`.
- API since **firmware 3.11**; password since **3.12** → header **`X-Password`** (403 without it). Some calls return **203**: treat it as success. Latest firmware 3.15a.
- FTP server exists, protected with the same network password (defaults/menu path UNVERIFIED).

## 8. What this means (summary of the spec changes made)

1. **MCP is the primary integration.** LM tools are secondary, for editor-only capabilities.
2. **Agent Plugin** replaces the chat participant.
3. **One `.mcp.json`** for Copilot + Claude Code; per-agent adapters corrected (OpenCode 2.x, Codex trusted-project, Gemini `-i`, Grok Build rename, Claude Code sidebar command).
4. **Skills installed to `.claude/skills`, `.github/skills`, `.agents/skills`**; `AGENTS.md` as the source with `CLAUDE.md` = `@AGENTS.md`.
5. **Companion MCP servers** (c64bridge, barryw/vice-mcp, RetroDebugger, Regenerator 2000, Ultimate64MCP) can be registered **alongside** RasterKick, but never bundled (licenses). RasterKick competes where they don't go: **Kick Assembler-first, source-aware (file:line ↔ address), LSP, and sharing the human's VS Code debug session.**
6. **MCP Tasks** for long operations (run-until, profiling, capture).
7. Ultimate client per §7.
