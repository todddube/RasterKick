# Settings

Every setting starts with `rasterkick.`. The easiest way to change them is **RasterKick: Open Setup**; they are also under **Settings → Extensions → RasterKick**, and in `settings.json`.

Settings can live in your **User** settings (all projects) or in **Workspace** settings (`.vscode/settings.json`, this project only). Per-project build options can also go in a [`rasterkick.json`](#project-file-rasterkickjson) file next to your sources.

## Look

| Setting    | Default | Meaning                                                                                                                                      |
| ---------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui.retro` | `true`  | C64 boot-screen banner with moving raster bars in the Setup panel (still when your system asks for reduced motion), raster-striped headings. |

Colour themes (**Preferences: Color Theme**): **RasterKick C64**, the C64 boot screen (light-blue border, deep-blue editor), and **RasterKick Raster Night**, black with raster accents. Both use the C64 palette, brightened where needed so text keeps at least 4.5:1 contrast.

## Tool paths

Leave a path empty to auto-detect it.

| Setting              | Tool                 | Notes                                                |
| -------------------- | -------------------- | ---------------------------------------------------- |
| `java.path`          | Java                 | Java 8 or later.                                     |
| `kickass.jar`        | `KickAss.jar`        | `KickAss.cfg` next to the jar is still read.         |
| `vice.path`          | VICE `x64sc`         | On macOS pick the `bin/x64sc` wrapper or `VICE.app`. |
| `retrodebugger.path` | RetroDebugger        | On macOS pick `Retro Debugger.app`.                  |
| `tools.c1541`        | VICE `c1541`         | Disk images.                                         |
| `tools.petcat`       | VICE `petcat`        | BASIC listings.                                      |
| `tools.exomizer`     | `exomizer`           | Packing.                                             |
| `custom.command`     | Your own run command | Used when `run.target` is `custom`.                  |

### One path per operating system

If you sync settings between machines, a path can be an object with one entry per OS. Each machine uses its own entry, and the Setup panel only changes the entry for the OS you are on:

```jsonc
"rasterkick.vice.path": {
  "osx": "/Applications/vice-arm64-gtk3/bin/x64sc",
  "windows": "C:\\C64\\GTK3VICE\\bin\\x64sc.exe",
  "linux": "/usr/bin/x64sc"
}
```

A plain string works on every OS.

### Where tools are found

For each tool RasterKick uses the first of:

1. the RasterKick setting above;
2. the `C64_*` environment variable: `C64_JAVA`, `C64_KICKASS_JAR`, `C64_X64SC`, `C64_RETRODEBUGGER`, `C64_C1541`, `C64_PETCAT`, `C64_EXOMIZER`;
3. the config file shared with [c64-agent-kit](https://github.com/todddube/c64-agent-kit)'s `c64.py`: `~/.config/c64-agent-kit/config.json` (`$XDG_CONFIG_HOME` if set), or `%APPDATA%\c64-agent-kit\config.json` on Windows;
4. your `PATH`;
5. the usual install folders (for example `/Applications/KickAssembler/KickAss.jar`, `/Applications/vice*/bin`, `/Applications/RetroDebugger*`).

**Doctor** can save the paths it found to the shared config (it asks first), so `c64.py` and AI agents use the same tools as your editor.

## Build

| Setting                | Default  | What it does                                                                                                        |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `kickass.classpath`    | `[]`     | Extra jars (Kick Assembler plugins) added to the class path.                                                        |
| `kickass.args`         | `[]`     | Extra Kick Assembler arguments for every build.                                                                     |
| `kickass.defines`      | `[]`     | Symbols passed as `-define NAME`.                                                                                   |
| `kickass.libdirs`      | `[]`     | `-libdir` directories, relative to the project.                                                                     |
| `build.outDir`         | `bin`    | Output directory, relative to the project. Never emptied.                                                           |
| `build.debugArtifacts` | `always` | Write the `.dbg` (debug info) and `.vs` (VICE labels) files. RetroDebugger's source view and VICE labels need them. |

## Editing

| Setting        | Default | Meaning                                                                                      |
| -------------- | ------- | -------------------------------------------------------------------------------------------- |
| `check.onType` | `true`  | Check with Kick Assembler as you type (unsaved changes included). See [Editing](editing.md). |
| `check.delay`  | `500`   | Milliseconds after the last keystroke before checking.                                       |

## Run and video

| Setting          | Default | What it does                                                                                         |
| ---------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `run.target`     | `vice`  | What **Run** (Ctrl+F5) uses: `vice`, `retrodebugger` or `custom`.                                    |
| `video.standard` | `ntsc`  | `ntsc` (17095 cycles per frame) or `pal` (19656). Used when running and by timing tools.             |
| `debug.backend`  | `vice`  | Emulator for **Debug** (F5): `vice` or `retrodebugger`. See [Debugging](debugging.md#retrodebugger). |
| `debug.trace`    | `false` | Log every VICE monitor message to the Debug Console (for bug reports).                               |

## VICE

| Setting               | Default  | What it does                                                                                                        |
| --------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `vice.args`           | `[]`     | Extra VICE arguments, added before the program.                                                                     |
| `vice.autostartMode`  | `inject` | How VICE loads the PRG: `inject` (fastest), `virtualfs` or `disk`.                                                  |
| `vice.warpOnLoad`     | `true`   | Warp while autostarting.                                                                                            |
| `vice.jamAction`      | `2`      | On a CPU JAM: 0 ask, 1 continue, 2 open the monitor, 3 reset, 4 power cycle, 5 quit.                                |
| `vice.loadLabels`     | `true`   | Load your labels into VICE's monitor.                                                                               |
| `vice.replaceRunning` | `true`   | Close the VICE that RasterKick started for this project before running again. Other VICE windows are never touched. |

## RetroDebugger

| Setting                         | Default      | What it does                                                                                                                          |
| ------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `retrodebugger.mode`            | `launchOnly` | `launchOnly`: start RetroDebugger and debug in its own window. `live` (the VS Code debugger over RetroDebugger) is not available yet. |
| `retrodebugger.machine`         | `c64`        | `c64` (emulated) or `c64u` (a real C64 Ultimate).                                                                                     |
| `retrodebugger.usePass`         | `true`       | Reload into the RetroDebugger that is already open instead of opening another window.                                                 |
| `retrodebugger.wait`            | `500`        | Milliseconds to wait before loading.                                                                                                  |
| `retrodebugger.start`           | `autojmp`    | `autojmp` (follow a BASIC `SYS` line), `alwaysjmp` (jump to the load address), `jmp` (jump to `jmpAddress`), `none`.                  |
| `retrodebugger.jmpAddress`      | `""`         | Start address for `jmp`: `$0810`, `0x0810`, decimal, or a label name.                                                                 |
| `retrodebugger.unpause`         | `true`       | Start running immediately.                                                                                                            |
| `retrodebugger.loadDebugInfo`   | `true`       | Load the `.dbg` file for RetroDebugger's source view.                                                                                 |
| `retrodebugger.loadSymbols`     | `true`       | Load your labels.                                                                                                                     |
| `retrodebugger.syncBreakpoints` | `true`       | Send your gutter breakpoints and `.break` lines.                                                                                      |
| `retrodebugger.layoutsFile`     | `""`         | Layouts file, e.g. `${workspaceFolder}/.rasterkick/rd-layouts.dat`, to keep your RetroDebugger window layout in the repo.             |
| `retrodebugger.args`            | `[]`         | Extra arguments. Unknown options pass through to its VICE core (e.g. `-ntsc`).                                                        |

`retrodebugger.headless` (default `false`): debug in RetroDebugger without its window.

## Custom run command

| Setting          | Default | What it does                                                                                           |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `custom.command` | `""`    | The program to run when `run.target` is `custom`.                                                      |
| `custom.args`    | `[]`    | Its arguments. These variables are replaced: `${prg}`, `${dbg}`, `${vs}`, `${projectDir}`, `${video}`. |

Example: run in an emulator of your choice:

```jsonc
"rasterkick.run.target": "custom",
"rasterkick.custom.command": "/usr/local/bin/my-emulator",
"rasterkick.custom.args": ["--${video}", "${prg}"]
```

## Ultimate

| Setting                   | Default | Meaning                                                                                                                          |
| ------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ultimate.host`           | (empty) | Your Ultimate's hostname (`c64u.local`) or IP address. Empty: Send to Ultimate looks for it. See [Running](running.md#ultimate). |
| `ultimate.runAfterUpload` | `true`  | Run the program after sending it; off: only load it.                                                                             |

The network password is not a setting: **RasterKick: Set Ultimate Password** keeps it in VS Code's secret storage.

## AI

| Setting           | Default | What it does                                                                                                                                                                                                               |
| ----------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai.enabled`      | `true`  | ✨ actions and the MCP server. Off removes both.                                                                                                                                                                           |
| `ai.agent`        | `auto`  | Where ✨ actions send their prompt: `auto` (the first found of Claude Code, Copilot, OpenCode, Codex CLI, Gemini CLI, else the clipboard), or one of `claude-code`, `copilot`, `opencode`, `codex`, `gemini`, `clipboard`. |
| `ai.contextLines` | `30`    | Lines of code around an error included in ✨ prompts.                                                                                                                                                                      |
| `ai.mcp.enabled`  | `true`  | Offer the RasterKick MCP server to agents and run the local bridge.                                                                                                                                                        |
| `ai.allowWrites`  | `ask`   | What agents may change through RasterKick's tools (breakpoints, stepping, starting the debugger): `ask`, `always` or `never`. Reading is always allowed.                                                                   |

See [AI agents](ai-agents.md).

## Project file: `rasterkick.json`

Put a `rasterkick.json` in the project folder to give one project its own options. Every field is optional, and paths are relative to the file. **RasterKick: Create rasterkick.json for This Project** writes a starting one, and VS Code completes and checks the fields as you type.

```json
{
  "main": "src/main.asm",
  "outDir": "bin",
  "video": "pal",
  "libdirs": ["lib"],
  "defines": ["DEBUG"],
  "kickassArgs": ["-showmem"],
  "run": { "target": "retrodebugger" },
  "debug": { "backend": "vice" }
}
```

| Field                               | Overrides                                                      |
| ----------------------------------- | -------------------------------------------------------------- |
| `main`                              | The main-file detection.                                       |
| `outDir`                            | `build.outDir`                                                 |
| `video`                             | `video.standard`                                               |
| `libdirs`, `defines`, `kickassArgs` | Added to `kickass.libdirs`, `kickass.defines`, `kickass.args`. |
| `run.target`                        | `run.target`                                                   |
| `debug.backend`                     | `debug.backend`                                                |

When a project sets `video`, the status bar's NTSC/PAL switch edits `rasterkick.json` instead of your settings.

## Moving from another C64 extension

**RasterKick: Import Settings from Other C64 Extensions** copies paths and options from `kickass-c64`, `kickassembler`, `kickass-studio`, `x16-kickAss` and `vs64`.
