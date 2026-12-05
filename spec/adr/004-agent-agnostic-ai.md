# ADR-004: AI through an agent-agnostic tool bridge (MCP + VS Code LM tools), not a bundled assistant

- **Status:** Proposed (2026-12-05), revised v0.2 same day after research/05

## Context

The owner wants AI and agentic help for coding, building, running, debugging and troubleshooting, and **users must be able to pick their agent** (Claude Code, OpenCode, Codex, Copilot, Gemini CLI, Cursor, local models). The owner already maintains c64-agent-kit (cross-agent SKILL.md skills + `c64.py`). RetroDebugger and the local VICE build each ship an MCP server.

## Options

| Option                                                                                                                                                                                               | Verdict                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A. Embed one LLM provider with our own chat UI                                                                                                                                                       | ✘ locks users into one vendor; we'd rebuild what the agents already do well                        |
| B. Only a Copilot chat participant                                                                                                                                                                   | ✘ excludes Claude Code / OpenCode / Codex users                                                    |
| C. Expose RasterKick capabilities as tools (one MCP server + the same tools as VS Code LM tools), ship skills, route UI actions to the chosen agent, **plus our own `@rasterkick` chat participant** | ✘ (v0.1) chat participants are **deprecated** and unsupported in VS Code's default Copilot harness |
| **D. As C, but MCP-first; LM tools only for editor-only capabilities; an Agent Plugin (skills + MCP) instead of a chat participant; no BYO-key chat of our own**                                     | ✔                                                                                                  |

## Decision

**D.**

- One tool implementation in `core/`. MCP is primary, registered via `registerMcpServerDefinitionProvider` (complete, noninteractive stdio definition, so it reaches Copilot-harness sessions) and via a shared workspace `.mcp.json` (Claude Code + Copilot). LM tools cover editor-only capabilities.
- An Agent Plugin (Agent Plugins 1.0 + `.claude-plugin`) bundles skills + MCP config, so the AI layer also works outside VS Code.
- Agent adapters handle config files and prompt hand-off.
- Writes are gated: read-only by default, confirmation on writes, hardware deploy confirmed every time.

## Consequences

- Agent config formats change, so each adapter is small and isolated (spike S9 verifies them).
- We must keep a localhost bridge secure: a per-window token, loopback only, and no shell tool.
- The c64-agent-kit skills become a shipped dependency, so versioning between the two repos is needed (S10).
