# Troubleshooting

Start with **RasterKick: Doctor: Check Tools**. It lists every tool, its version and where it was found, and offers a fix for each problem: pick a found copy, browse for one, or copy a command that fixes it. The full report is also in the **RasterKick** output channel.

## "Java not found" or "KickAss.jar not found"

Install Java 8 or later and Kick Assembler, then run **Doctor** again, or set `rasterkick.java.path` and `rasterkick.kickass.jar` in **RasterKick: Open Setup**. See [where tools are found](settings.md#where-tools-are-found).

## macOS: "blocked by macOS Gatekeeper (quarantined)"

Apps downloaded outside the App Store, RetroDebugger and VICE included, are marked as quarantined and macOS may refuse to start them. Doctor detects this and copies the fix for you:

```sh
xattr -dr com.apple.quarantine "/Applications/RetroDebugger-v1.0.0/Retro Debugger.app"
```

Use the path of your own copy. Or open the app once from Finder with right-click → **Open**.

## VICE: "MCP build" in Doctor

Some VICE builds include an MCP server (`-mcpserver`). It listens on port 6510 by default, the same port as VICE's remote text monitor, so the two clash if both are on. Doctor marks such a build with **MCP build**. If you have more than one VICE installed, Doctor shows all of them; pick the one you want to use.

## Another extension takes over `.asm` files

Other assembler extensions, such as `captainjinx.kickass-c64` and `code-ca65`, also claim `.asm` files. If the status bar shows no `▶ VICE · NTSC` item, or ⇧⌘B does something else:

- disable the other extension for this workspace (Extensions view → the extension → **Disable (Workspace)**); or
- click the language name in the status bar and choose **Kick Assembler (RasterKick)**; or
- add to your settings:

  ```json
  "files.associations": { "*.asm": "kickass" }
  ```

Moving from one of those extensions? **RasterKick: Import Settings from Other C64 Extensions** copies your paths across.

## The wrong file is built

RasterKick builds the project's main file, not necessarily the one you are editing: `main.asm`, else `<folder name>.asm`, else the only `.asm` in the folder. Hover the status bar to see which one it chose. To choose yourself, create a `rasterkick.json` with `"main": "yourfile.asm"` (**RasterKick: Create rasterkick.json for This Project**).

## VICE starts but nothing happens, or it quits at once

Look at the log next to the program, `bin/<name>.prg-vice.log`, and the command line in the **RasterKick** output channel. Try `vice.autostartMode: "virtualfs"` or `"disk"` if `inject` doesn't suit your program.

## RetroDebugger opens a second window

`rasterkick.retrodebugger.usePass` must be on (the default) for RasterKick to reload into the open window.

## An agent can't find the RasterKick tools

- Check that `rasterkick.ai.enabled` and `rasterkick.ai.mcp.enabled` are on.
- Claude Code: run **RasterKick: Connect an AI Agent (MCP)…** again and restart Claude Code.
- **RasterKick: Show Agent Tool Log** shows whether calls arrive.

## Still stuck?

Open an issue at <https://github.com/todddube/RasterKick/issues> with the Doctor report from the **RasterKick** output channel.
