# Connect an AI agent

RasterKick gives your agent three tools:

- `rk_project_info`: the project, its main file and the tools found
- `rk_build`: build and get the problems back
- `rk_diagnostics`: the problems VS Code is showing

**GitHub Copilot** gets them automatically. For **Claude Code** or any other MCP agent, use **Connect an AI Agent**; RasterKick asks before changing any agent config.

Every Kick Assembler error also offers **✨ Fix with \<agent\>** in its quick fixes.

Optional: set `rasterkick.ai.enabled` to `false` to turn all of this off.
