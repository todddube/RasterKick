# Find your tools

RasterKick needs **Java** and **Kick Assembler** to build, and **VICE** or **RetroDebugger** to run.

It looks for them on its own, in this order:

1. RasterKick settings
2. `C64_*` environment variables (`C64_KICKASS_JAR`, `C64_X64SC`, …)
3. the config shared with c64-agent-kit's `c64.py`
4. your `PATH`
5. the usual install folders, such as `/Applications/KickAssembler/KickAss.jar`

**Doctor** shows what it found, the versions, and a fix for anything missing, including macOS Gatekeeper blocks.
