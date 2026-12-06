# Getting started with RasterKick

RasterKick builds Commodore 64 programs with Kick Assembler and runs them in VICE or RetroDebugger, from VS Code. This page takes you from install to a running program.

## 1. Install the tools

| Tool                           | Needed for         | Where to get it                             |
| ------------------------------ | ------------------ | ------------------------------------------- |
| Java 8 or later                | building           | any JDK or JRE                              |
| Kick Assembler (`KickAss.jar`) | building           | <http://theweb.dk/KickAssembler>            |
| VICE (`x64sc`)                 | running            | <https://vice-emu.sourceforge.io>           |
| RetroDebugger                  | running (optional) | <https://github.com/slajerek/RetroDebugger> |
| `c1541`, `petcat`, `exomizer`  | optional extras    | come with VICE / exomizer                   |

You don't have to tell RasterKick where these are: it looks in the usual install folders, on your `PATH`, in the `C64_*` environment variables, and in the config shared with c64-agent-kit. See [Settings](settings.md#where-tools-are-found).

## 2. Check what was found

Run **RasterKick: Doctor: Check Tools** from the Command Palette (⇧⌘P / Ctrl+Shift+P). It lists every tool, its version and where it came from, and offers a fix for anything missing or blocked.

## 3. Open the Setup panel

**RasterKick: Open Setup** shows every path and option on one page: auto-detect, Browse (it understands macOS `.app` bundles), live version checks, and a choice of saving to your **User** settings or to **This workspace**. Already used another C64 extension? Click **Import from other C64 extensions**.

## 4. Build

Open a `.asm` file and press **⇧⌘B** (macOS) or **Ctrl+Shift+B**. RasterKick picks the project's main file:

1. `main` in `rasterkick.json`, if the project has one;
2. otherwise `main.asm` in the file's folder;
3. otherwise `<folder name>.asm`;
4. otherwise the only `.asm` file in the folder;
5. otherwise the file you are editing.

Errors and warnings appear in the **Problems** panel at the exact spot, including errors inside `#import`ed files. The build output, with the memory map, goes to the **RasterKick** output channel. Output files go to `bin/`, which RasterKick never empties.

## 5. Edit

Problems appear as you type. F12 goes to a definition (also across `#import`s), F2 renames everywhere, and hovering a mnemonic, label or `$d020` explains it. See [Editing](editing.md).

## 6. Run

Press **Ctrl+F5** to build and run. The status bar shows where Run goes and the video standard, for example `▶ VICE · NTSC`; click it to switch. See [Running](running.md).

## 7. Debug

Click in the gutter next to a line of code to set a breakpoint and press **F5**. RasterKick builds, starts VICE and stops there; step with F10 / F11 / ⇧F11 and look at registers, labels and memory in the Variables view. See [Debugging](debugging.md).

## 8. Connect an AI agent (optional)

RasterKick gives agents tools to build your project and read its problems. GitHub Copilot gets them automatically; for Claude Code run **RasterKick: Connect an AI Agent (MCP)…**. See [AI agents](ai-agents.md).

## Other extensions that claim `.asm`

If `captainjinx.kickass-c64`, `code-ca65` or another assembler extension is installed, it may take over `.asm` files. Disable it for the workspace, or use **Change Language Mode → Kick Assembler (RasterKick)**. See [Troubleshooting](troubleshooting.md).
