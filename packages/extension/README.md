# RasterKick

![RasterKick](https://raw.githubusercontent.com/todddube/RasterKick/main/packages/extension/images/banner.png)

**Kick Assembler + VICE + RetroDebugger + your AI agent, in VS Code.**

Build Commodore 64 programs with Kick Assembler, see errors where they are, and run them in VICE or RetroDebugger with one key. NTSC first. Works with the AI agent you already use.

> **Preview.** Editing (problems while typing, go to definition, rename, hover, completion), build, run, debugging in VICE (F5), Setup and AI tools work today. [Roadmap](https://github.com/todddube/RasterKick/blob/main/spec/03-roadmap.md).

## Features

- **Sidebar:** a RasterKick icon in the Activity Bar with every action in one place (build, run, debug, project, tools, setup) and a live **Activity** feed of builds, runs, debug sessions and agent calls, each clickable, with a Stop button while something runs.
- **Build** (⇧⌘B / Ctrl+Shift+B): Kick Assembler runs in the background. Errors and warnings go to the Problems panel at the exact spot, also inside `#import`ed files. The memory map goes to the output. `bin/` is never emptied.
- **Run** (Ctrl+F5) in **VICE**, **RetroDebugger** or your own command, switched from the status bar (`▶ VICE · NTSC`).
  - VICE starts with your labels in the monitor, and running again replaces its window instead of opening another.
  - RetroDebugger reloads into the open window, with your source (`.dbg`) and your breakpoints.
- **Edit** with a language server: problems while you type, go to definition and rename across `#import`s, outline, hovers that explain mnemonics (cycles, flags) and hardware registers (`$d020` → border color), completion with macro parameters.
- **Build pipeline**: post-build steps (exomizer, .d64 with c1541, anything) and a **Memory Map** panel with overlaps, I/O/ROM warnings and free RAM.
- **Send to Ultimate**: build and run on your real C64 (Ultimate II+ / Ultimate 64, found on the network).
- **Debug** (F5) in VICE or RetroDebugger: gutter, conditional and **raster-line** breakpoints, `.break` / `.watch`, watchpoints on labels, a **C64 view** with the live screen and the decoded VIC-II, step over / into / out by source line, registers, labels, VIC-II registers, memory in the hex editor, and a disassembly view.
- **NTSC first:** 17095 cycles per frame by default; switch to PAL per project.
- **Setup panel** (_RasterKick: Open Setup_): every path and option on one page, with auto-detect, live version checks and per-OS paths for synced settings. Import your settings from `kickass-c64`, `kickassembler`, `kickass-studio`, `x16-kickAss` or `vs64`.
- **Doctor:** finds every tool, shows versions, and fixes what is missing, including macOS Gatekeeper blocks.
- **Retro look:** two colour themes, **RasterKick C64** (the boot screen: light-blue border, deep-blue editor) and **RasterKick Raster Night**, in the C64 palette tuned for readability; a raster-bar banner in the Setup panel.
- **Claude Code plugin** and C64 skills for any agent: `/plugin install rasterkick --marketplace todddube/RasterKick`.
- **AI agents:** MCP tools for GitHub Copilot (automatic), Claude Code, OpenCode, Codex CLI, Gemini CLI and any MCP agent: build and read problems, look up symbols, the memory map and C64 registers, and drive the debugger session you are watching (asking you before any change). Every error offers **✨ Fix with \<agent\>**; a crash in the debugger offers **✨ Why did it crash?**.
- **`rasterkick.json`** per project: main file, output folder, video standard, defines, library folders, run target.

## The sidebar

![The RasterKick sidebar: Actions and a live Activity feed](https://raw.githubusercontent.com/todddube/RasterKick/main/packages/extension/images/sidebar-expanded.png)

Collapsed, it is one icon in the Activity Bar:

![The RasterKick icon in the Activity Bar, sidebar closed](https://raw.githubusercontent.com/todddube/RasterKick/main/packages/extension/images/sidebar-collapsed.png)

## Install

RasterKick is a preview and is not on the Marketplace yet. Install the `.vsix` from a [GitHub release](https://github.com/todddube/RasterKick/releases) (or build it yourself with `npm run package`):

- **VS Code:** Extensions view → **⋯** → **Install from VSIX…** → pick `rasterkick.vsix`.
- **Terminal:** `code --install-extension rasterkick.vsix`

Then reload the window. VS Code 1.105 or later is required. To update, install the newer `.vsix` over the old one.

Click the **RasterKick** icon in the Activity Bar for the sidebar (see [Getting started](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/getting-started.md#the-sidebar)).

## Quick start

1. Install Java, [Kick Assembler](http://theweb.dk/KickAssembler) and [VICE](https://vice-emu.sourceforge.io) (and [RetroDebugger](https://github.com/slajerek/RetroDebugger) if you like).
2. Run **RasterKick: Doctor: Check Tools**. RasterKick usually finds everything on its own.
3. Open a `.asm` file and press **Ctrl+F5**.

Or follow the walkthrough: **Help → Welcome → Get started with RasterKick**.

## Try it

[`examples/`](https://github.com/todddube/RasterKick/tree/main/examples) has a raster-bar demo and a crash demo, with a guided tour: build, run, F12, F2, hovers, F5, ✨ Why did it crash?.

![raster-demo running in VICE](https://raw.githubusercontent.com/todddube/RasterKick/main/examples/raster-demo/screenshot.png)

## Documentation

The guides are included in the extension (**RasterKick: Open Documentation**) and on GitHub:

- [Getting started](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/getting-started.md)
- [Settings](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/settings.md): every setting, per-OS paths, `rasterkick.json`, where tools are found
- [Editing](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/editing.md): problems while typing, navigation, rename, hover, completion
- [Running](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/running.md): VICE, RetroDebugger, custom commands, NTSC/PAL
- [Debugging](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/debugging.md): F5 in VICE, breakpoints, stepping, memory
- [AI agents](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/ai-agents.md): MCP tools, debugger tools, connecting your agent, ✨ actions
- [Troubleshooting](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/troubleshooting.md)

## Other assembler extensions

RasterKick registers the language **Kick Assembler (RasterKick)** (`kickass`) for `.asm`, `.inc` and `.s`. If another assembler extension, such as `kickass-c64` or `code-ca65`, is installed, disable it for the workspace or use _Change Language Mode → Kick Assembler (RasterKick)_. [More](https://github.com/todddube/RasterKick/blob/main/packages/extension/docs/troubleshooting.md#another-extension-takes-over-asm-files).

## Feedback

Issues and ideas: <https://github.com/todddube/RasterKick/issues>. Source, specs and research: <https://github.com/todddube/RasterKick>.

MIT licensed. By RetroDubTRVA.
