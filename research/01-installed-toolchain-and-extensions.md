# 01: What is installed today (local audit, 2026-12-05)

## VS Code extensions (C64-related)

| Extension                                 | Version | What it actually does                                                                                                                                                                   |
| ----------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `captainjinx.kickass-c64` "KickAss (C64)" | 1.7.1   | Syntax (Swoffa tmLanguage), snippets, hovers (opcodes, illegal opcodes, VIC/SID registers, KickAss directives), diagnostics, Build / Build+Run / Build+Debug (+ "Startup.asm" variants) |
| `tlgkccampbell.code-ca65`                 | 1.2.9   | ca65 syntax, problem matchers, a `ca65` task type. **Also claims `.asm/.s/.inc`**, so it competes with KickAss for file association                                                     |

### How `kickass-c64` is built (≈250 lines of JS, MIT)

- `client/extension.js` registers 6 commands and a hover provider, starts an LSP client.
- `client/commands/compile.js`: `spawnSync(java -cp KickAss.jar kickass.KickAssembler -odir bin -log bin/buildlog.txt -showmem [-vicesymbols | -debugdump] file)`.
  - Builds **next to the active file** into `bin/`, which it **deletes first** by default (`emptyBinFolderBeforeBuild`).
  - **Synchronous** spawn: VS Code's extension host blocks during a build.
  - Output only goes to an output channel. **No problem matcher**, so errors from the _build_ never reach the Problems panel (only the LSP's on-type diagnostics do).
  - `// @kickass-build "file-to-run": "x.prg"` annotations override what gets run.
- `client/commands/run.js`: spawns VICE with `-logfile` and, when debugging, `-moncommands <file>.vs` (labels and `.break` from `-vicesymbols`). Or C64 Debugger with `-layout`, `-prg`, `-autojmp`, `-debuginfo .dbg`, `-wait 2500`.
  - `shell: true` + `detached`: no handle kept, so it can't reuse, stop or talk to the emulator afterwards.
- `server/server.js` (222 lines): on every change runs KickAss with `-noeval -asminfo errors -asminfo files -asminfotostdout`, maps errors to diagnostics. **No completion, go-to-definition, references, symbols, rename.**
- Settings: `kickass-c64.kickAssJar`, `javaBin`, `viceBin`, `c64DebuggerBin`, `runWithC64Debugger`, `debugWithC64Debugger`, `emptyBinFolderBeforeBuild`, `kickAssAdditionalClassPath`. Note: the setting name in the user's settings.json, `kickass-c64.useC64Debugger`, is stale (not read by 1.7.1).
- No DAP. "Debug" = "launch an emulator with symbols". No breakpoints from the gutter, no stepping in VS Code.

**Verdict:** a good, readable, MIT-licensed _reference_ for the hover JSON data (VIC/SID registers, opcodes) and the C64 Debugger launch arguments. Too thin to be the base of a new extension.

## settings.json leftovers: what else has been tried

`settings.json` still contains settings for extensions that are no longer installed:

| Prefix                                                       | Extension (identified)                 | Status                                  |
| ------------------------------------------------------------ | -------------------------------------- | --------------------------------------- |
| `kickassembler.*` (incl. `debugger.runtime` → RetroDebugger) | `paulhocker.kick-assembler-vscode-ext` | uninstalled; Windows paths `C:\C64\...` |
| `kickass-studio.*`                                           | `sanmont.kickass-studio`               | uninstalled; abandoned upstream         |
| `vs64.kickInstallDir`                                        | `rosc.vs64`                            | uninstalled                             |
| `x16-kickAss.*`                                              | `Vrokin.x16-kickAss`                   | uninstalled (Commander X16)             |

Several of these have Windows paths: settings are synced from a Windows machine. **RasterKick must support per-OS tool paths** (see spec).

## Toolchain on this Mac

| Tool                        | Where                                                                                                                  | Version                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Java                        | `/usr/bin/java`                                                                                                        | 26.0.1                                                                                      |
| Kick Assembler              | `/Applications/KickAssembler/KickAss.jar` (+ `KickAss.cfg` = `-libdir .`, `KickAssembler.pdf`, `Examples/`)            | 5.25                                                                                        |
| VICE                        | `/Applications/vice-arm64-gtk3/bin/` and `/Applications/vice-arm64-gtk3-3.10/bin/` (x64sc, c1541, petcat, cartconv, …) | 3.10 arm64 GTK3. Two copies: `doctor` must pick one deterministically                       |
| RetroDebugger               | `/Applications/RetroDebugger-v1.0.0/Retro Debugger.app`                                                                | 1.0.0, **universal (arm64 + x86_64)**, embeds VICE 3.10 core. See [04](04-retrodebugger.md) |
| Regenerator 2000            | `/Applications/regenerator/regenerator2000`                                                                            | (has an MCP server)                                                                         |
| cc65 / ACME / 64tass / dasm | not installed                                                                                                          | n/a                                                                                         |
| C64 Debugger (old)          | not installed                                                                                                          | superseded by RetroDebugger                                                                 |

## Existing in-house tooling to reuse (not duplicate)

- **`~/Github/c64-agent-kit`**, `skills/c64-toolchain/scripts/c64.py` (stdlib Python). It already solves tool discovery (env → config → PATH → usual install dirs per OS), `build` with filtered output, `run`, `shot` (screenshot at exact cycle), `peek`, `mon` (headless VICE monitor). Its discovery rules and NTSC-first defaults are the behaviour RasterKick should match. Ideally both read the **same config file** (see spec §Config).
- **`~/Github/C64-Projects`**: real workload. Conventions RasterKick must handle:
  - project = dir with `main.asm` **or** a single top-level `.asm`; output to `<project>/bin/`
  - shared includes via relative `#import "../C64-Standards/include/..."`
  - **NTSC first** (17095 cycles/frame), PAL second
  - deploy target: **Ultimate II+** (FTP to `/Usb0/Dev/`, currently manual)
  - generated sources (Galactic Rasterbar), exomizer post-step via `build.sh`
