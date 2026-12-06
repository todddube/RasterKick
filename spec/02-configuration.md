# RasterKick: configuration

Settings come from four places. Where they overlap, the higher row wins:

| Precedence | Where                                               | What lives there                                              |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------- |
| 1          | `launch.json` (`type: "rasterkick"`)                | per-debug-session overrides                                   |
| 2          | `rasterkick.json` in the project folder             | project facts: main file, video standard, backend, post-build |
| 3          | VS Code settings `rasterkick.*` (user or workspace) | tool paths, args, defaults                                    |
| 4          | `~/.config/rasterkick/tools.json`                   | discovered tool paths, **shared with `c64-agent-kit/c64.py`** |
| 5          | Auto-discovery                                      | env vars → PATH → usual install dirs per OS                   |

**Per-OS paths.** Every path setting accepts either a string or an object `{ "osx": "...", "windows": "...", "linux": "..." }`. Settings sync across machines, so this stops the macOS and Windows paths from overwriting each other, which is what happens in today's settings.json.

## Settings reference (`rasterkick.*`)

### Toolchain

| Key                                             | Type                | Default    | Notes                                                                                                            |
| ----------------------------------------------- | ------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `java.path`                                     | path                | auto       | setting → `JAVA_HOME` → `/usr/libexec/java_home` → PATH                                                          |
| `kickass.jar`                                   | path                | auto       | `/Applications/KickAssembler/KickAss.jar`, `C:\C64\KickAssembler\KickAss.jar`, …                                 |
| `kickass.classpath`                             | string[]            | `[]`       | plugin jars                                                                                                      |
| `kickass.args`                                  | string[]            | `[]`       | extra args for every build (`KickAss.cfg` is still honored)                                                      |
| `kickass.defines`                               | object              | `{}`       | `-define` symbols                                                                                                |
| `kickass.libdirs`                               | string[]            | `[]`       | relative to the project                                                                                          |
| `build.outDir`                                  | string              | `"bin"`    |                                                                                                                  |
| `build.cleanOwnArtifactsOnly`                   | bool                | `true`     | never wipe the whole `bin/`                                                                                      |
| `build.debugArtifacts`                          | `"always"\|"never"` | `"always"` | `-debugdump` + `-vicesymbols`. Changed in M1: tiny files that Run needs (RetroDebugger source view, VICE labels) |
| `build.postBuild`                               | Step[]              | `[]`       | e.g. `{ "run": "exomizer", "args": [...] }`                                                                      |
| `tools.c1541`, `tools.petcat`, `tools.exomizer` | path                | auto       |                                                                                                                  |

### Emulator selection

| Key                              | Type                                            | Default  | Notes                                                                               |
| -------------------------------- | ----------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| `run.target`                     | `"vice"\|"retrodebugger"\|"ultimate"\|"custom"` | `"vice"` | what **Run** (Ctrl+F5) uses                                                         |
| `debug.backend`                  | `"vice"\|"retrodebugger"`                       | `"vice"` | what **Debug** (F5) uses when launch.json doesn't say                               |
| `debug.trace`                    | bool                                            | `false`  | log every VICE binary monitor message to the Debug Console                          |
| `check.onType`                   | bool                                            | `true`   | on-type Kick Assembler check (C2), unsaved buffers via `-replacefile`, temp out dir |
| `check.delay`                    | number (ms)                                     | `500`    | debounce for the on-type check                                                      |
| `video.standard`                 | `"ntsc"\|"pal"`                                 | `"ntsc"` | owner's hardware is NTSC; drives timing views + emulator flags                      |
| `emulator.reuse`                 | bool                                            | `true`   | reload into a running emulator instead of spawning a new one                        |
| `emulator.keepRunningAfterDebug` | bool                                            | `false`  |                                                                                     |
| `custom.command` / `custom.args` | path / string[]                                 | n/a      | args support `${prg}`, `${dbg}`, `${vs}`, `${projectDir}`                           |

### VICE

| Key                   | Type                            | Default    | Notes                                                                                                       |
| --------------------- | ------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| `vice.path`           | path                            | auto       | prefers `vice-arm64-gtk3*/bin/x64sc`. With several installs, uses the highest version (or the one set here) |
| `vice.machine`        | string                          | `"x64sc"`  | x64sc / x128 / xscpu64 …                                                                                    |
| `vice.args`           | string[]                        | `[]`       | appended last                                                                                               |
| `vice.monitorPort`    | number \| `"auto"`              | `"auto"`   | binary monitor port                                                                                         |
| `vice.autostartMode`  | `"inject"\|"virtualfs"\|"disk"` | `"inject"` | `-autostartprgmode 1/0/2`                                                                                   |
| `vice.warpOnLoad`     | bool                            | `true`     | `-autostart-warp`                                                                                           |
| `vice.isolatedConfig` | bool                            | n/a        | **Deferred to M2** (agent-launched emulators); interactive runs keep the user's own vicerc                  |
| `vice.jamAction`      | number                          | `2`        | open the monitor on a JAM (continuing silently would hide crashes)                                          |
| `vice.loadLabels`     | bool                            | `true`     | label lines only via `-moncommands`, so `.break` does not stop a plain Run                                  |
| `vice.replaceRunning` | bool                            | `true`     | close the VICE RasterKick started for this project before running again (M2 reloads in place)               |

### RetroDebugger (configurable as both a run target and a debug backend)

| Key                                         | Type                                    | Default                          | Notes                                                                                                                                                      |
| ------------------------------------------- | --------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `retrodebugger.path`                        | path                                    | auto                             | macOS: `/Applications/RetroDebugger*/Retro Debugger.app/Contents/MacOS/Retro Debugger` (spaces handled); Windows: `C:\C64\RetroDebugger\RetroDebugger.exe` |
| `retrodebugger.mode`                        | `"launchOnly"\|"live"`                  | `"live"`                         | `launchOnly` = old-extension behaviour (spawn + `-pass`, debug in RD's own UI). `live` = VS Code debugger over WebSocket                                   |
| `retrodebugger.machine`                     | `"c64"\|"c64u"`                         | `"c64"`                          | `c64u` = real C64 Ultimate                                                                                                                                 |
| `retrodebugger.usePass`                     | bool                                    | `true`                           | reload into the running instance with `-pass`                                                                                                              |
| `retrodebugger.wait`                        | number (ms)                             | `500`                            | `-wait` (old extensions used 2500)                                                                                                                         |
| `retrodebugger.start`                       | `"autojmp"\|"alwaysjmp"\|"jmp"\|"none"` | `"autojmp"`                      | `"jmp"` uses `retrodebugger.jmpAddress`. Avoid the BASIC-snapshot reset path: PAL-only                                                                     |
| `retrodebugger.jmpAddress`                  | string                                  | `""`                             | e.g. `"$0810"` or a label name (resolved via `.dbg`)                                                                                                       |
| `retrodebugger.unpause`                     | bool                                    | `true`                           | `-unpause`                                                                                                                                                 |
| `retrodebugger.loadDebugInfo`               | bool                                    | `true`                           | `-debuginfo x.dbg` (source view inside RD)                                                                                                                 |
| `retrodebugger.loadSymbols`                 | bool                                    | `true`                           | `-symbols x.vs`                                                                                                                                            |
| `retrodebugger.syncBreakpoints`             | bool                                    | `true`                           | writes VS Code gutter breakpoints + `.break` to a `-breakpoints` file (launch-only mode) or sends them over WS (live mode)                                 |
| `retrodebugger.layoutsFile`                 | path                                    | `""`                             | `--layouts-file`, e.g. `${workspaceFolder}/.rasterkick/rd-layouts.dat` to version your workspace                                                           |
| `retrodebugger.ws.host` / `.port` / `.path` | string / number / string                | `127.0.0.1` / `3563` / `/stream` |                                                                                                                                                            |
| `retrodebugger.ws.autoEnable`               | `"ask"\|"never"`                        | `"ask"`                          | offer to set `RunDebuggerServerWebSockets: true` in RD's `settings.hjson` (backup first, needs a restart)                                                  |
| `retrodebugger.args`                        | string[]                                | `[]`                             | extra args (unknown flags pass through to the VICE core, e.g. `-ntsc`)                                                                                     |

### Ultimate (deploy)

| Key                       | Type            | Default       | Notes                                   |
| ------------------------- | --------------- | ------------- | --------------------------------------- |
| `ultimate.host`           | string          | `""`          | IP / hostname                           |
| `ultimate.transport`      | `"rest"\|"ftp"` | `"rest"`      |                                         |
| `ultimate.ftpPath`        | string          | `"/Usb0/Dev"` | matches the current manual workflow     |
| `ultimate.runAfterUpload` | bool            | `true`        |                                         |
| _(password)_              | SecretStorage   | n/a           | via `RasterKick: Set Ultimate Password` |

### Language

| Key                       | Type                        | Default                  |
| ------------------------- | --------------------------- | ------------------------ |
| `language.diagnostics`    | `"onType"\|"onSave"\|"off"` | `"onType"`               |
| `language.debounceMs`     | number                      | `400`                    |
| `language.engine`         | `"builtin"\|"kickass_ls"`   | `"builtin"`              |
| `language.fileExtensions` | string[]                    | `[".asm", ".inc", ".s"]` |

## `launch.json` examples

**Shipped (M2, VICE):** F5 needs no launch.json. Options: `main` (any .asm of the project; default the active editor), `build` (default true), `program` + `debugInfo` (debug an existing .prg/.dbg instead of building), `stopOnEntry`, `entry` (label or `$addr`, default `start`), `useDirectives` (`.break`/`.watch`, default true), `video`, `viceArgs`. User guide: [debugging.md](../packages/extension/docs/debugging.md). The RetroDebugger and `attach` configurations below are **planned (M3)**; `backend` is not read yet (the `debug.backend` setting is).

```jsonc
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Debug in VICE (NTSC)",
      "type": "rasterkick",
      "request": "launch",
      "main": "${workspaceFolder}/spritemove/main.asm", // build this project first
      "video": "ntsc",
      "stopOnEntry": false,
    },
    {
      "name": "Debug in RetroDebugger (live)",
      "type": "rasterkick",
      "request": "launch",
      "backend": "retrodebugger",
      "program": "${workspaceFolder}/scroller/scroller.asm",
      "retrodebugger": { "mode": "live", "layoutsFile": "${workspaceFolder}/.rasterkick/rd-layouts.dat" },
    },
    {
      "name": "Attach to running RetroDebugger",
      "type": "rasterkick",
      "request": "attach",
      "backend": "retrodebugger",
      "program": "${workspaceFolder}/scroller/scroller.asm", // for the .dbg source map
    },
    {
      "name": "Attach to running VICE :6502",
      "type": "rasterkick",
      "request": "attach",
      "backend": "vice",
      "port": 6502,
    },
  ],
}
```

## `rasterkick.json` (project)

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/<owner>/RasterKick/main/schema/rasterkick.schema.json",
  "main": "main.asm",
  "outDir": "bin",
  "video": "ntsc",
  "libdirs": ["../C64-Standards/include"],
  "debug": { "backend": "retrodebugger" },
  "postBuild": [
    { "run": "exomizer", "args": ["sfx", "sys", "-o", "bin/galactic_rasterbar.prg", "bin/main.prg"] },
  ],
  "deploy": { "target": "ultimate" },
}
```

## Shared `tools.json` (with c64-agent-kit)

```json
{
  "java": "/usr/bin/java",
  "kickass": "/Applications/KickAssembler/KickAss.jar",
  "x64sc": "/Applications/vice-arm64-gtk3/bin/x64sc",
  "retrodebugger": "/Applications/RetroDebugger-v1.0.0/Retro Debugger.app/Contents/MacOS/Retro Debugger",
  "c1541": "/Applications/vice-arm64-gtk3/bin/c1541"
}
```

`Doctor` writes this file, but only after asking. `c64.py` already keeps a saved config. **Spike S7:** align the path and keys with c64.py's existing `config_path()`, or have RasterKick read c64.py's file instead of inventing a new one.

## Commands

| Command                                                                 | Default key (mac)  |
| ----------------------------------------------------------------------- | ------------------ |
| `RasterKick: Build`                                                     | ⇧⌘B (via the task) |
| `RasterKick: Build and Run`                                             | ⌃F5                |
| `RasterKick: Build and Debug`                                           | F5                 |
| `RasterKick: Run in VICE` / `Run in RetroDebugger` / `Send to Ultimate` | n/a                |
| `RasterKick: Switch Debug Backend` (status bar: `▶ VICE · NTSC`)        | n/a                |
| `RasterKick: Toggle NTSC/PAL`                                           | n/a                |
| `RasterKick: Doctor`                                                    | n/a                |
| `RasterKick: Enable RetroDebugger WebSocket Server`                     | n/a                |
| `RasterKick: Configure MCP for Agents`                                  | n/a                |
| `RasterKick: Disable Conflicting C64 Extensions`                        | n/a                |

Keybindings apply only when `editorLangId == kickass`. The language id is `kickass`, **not** `kickassembler`, which five other extensions already claim.
