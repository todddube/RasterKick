# Running your program

**Build and Run** (Ctrl+F5) builds the project and, if the build succeeds, starts it in the emulator chosen by `rasterkick.run.target` (or `run.target` in the project's `rasterkick.json`). If the build fails, nothing runs and you are offered the Problems panel.

| Command                                        | What it does                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| **RasterKick: Build and Run**                  | Build, then run in the current target.                                          |
| **RasterKick: Run Last Build**                 | Run the last successful build without building again (builds if there is none). |
| **RasterKick: Build and Run in VICE**          | Build and run in VICE whatever the target setting says.                         |
| **RasterKick: Build and Run in RetroDebugger** | The same, in RetroDebugger.                                                     |
| **RasterKick: Stop Emulator**                  | Close the VICE windows RasterKick started.                                      |
| **RasterKick: Switch Run Target**              | The status bar menu.                                                            |
| **RasterKick: Toggle NTSC/PAL**                | Switch the video standard.                                                      |

The ▶ button in the editor title bar also builds and runs.

## The status bar

While a Kick Assembler file is open, the status bar shows where Run goes and the video standard, for example `▶ VICE · NTSC`. Hover it for the cycle budget and the project's main file; click it for a menu with Build, Run, the run target, NTSC/PAL, Setup and Doctor.

## VICE

RasterKick starts `x64sc` with:

- `-ntsc` or `-pal` from the video standard;
- the program autostarted (`vice.autostartMode`, `vice.warpOnLoad`);
- `-jamaction` from `vice.jamAction` (default: open the monitor on a JAM);
- your labels loaded into the monitor (`vice.loadLabels`), so the monitor shows names instead of addresses. RasterKick writes a labels-only copy, `<name>.labels.vs`, so `.break` lines don't stop a plain Run;
- a log file next to the program: `<name>.prg-vice.log`;
- anything in `vice.args`.

Running again closes the VICE that RasterKick opened for this project first (`vice.replaceRunning`), so you don't collect windows. VICE windows you started yourself are never touched. **Stop Emulator** closes RasterKick's VICE windows; if VICE ignores the request to quit, it is forced to after 2 seconds.

The exact command line is printed in the **RasterKick** output channel.

## Ultimate

**RasterKick: Send to Ultimate** builds the project and sends the program to your Ultimate II+ or Ultimate 64 over the network, where it runs (turn off `rasterkick.ultimate.runAfterUpload` to only load it). Pick **Ultimate** as the run target and **Ctrl+F5** does the same.

| Command                                            | What it does                                                                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **RasterKick: Send to Ultimate**                   | Build and send. The first time, it looks for Ultimates on the network and asks which one.                                  |
| **RasterKick: Choose Ultimate (find on network)…** | Lists the Ultimates that answer (name, model, firmware), or lets you type an address. Saved in `rasterkick.ultimate.host`. |
| **RasterKick: Test Ultimate Connection**           | Shows the model, firmware and name of the Ultimate at that address.                                                        |
| **RasterKick: Set Ultimate Password…**             | The Ultimate's network password, kept in VS Code's secret storage (not in settings).                                       |

Needs:

- firmware **3.11** or later (the REST API); a network password needs 3.12;
- names like `c64u.local` need firmware 3.12 (set the name in the Ultimate's menu: Network → Host Name); an IP address always works;
- **Find on network** needs the Ultimate's Ident service, which is on by default.

The Setup panel has the same under **Ultimate II+ / Ultimate 64**.

## RetroDebugger

RetroDebugger has its own debugger UI: disassembly, memory, VIC-II views and a source view. RasterKick starts it with the program and, by default:

- reloads into the RetroDebugger that is already open instead of opening a second one (`retrodebugger.usePass`);
- loads the `.dbg` file so RetroDebugger's source view shows your code (`retrodebugger.loadDebugInfo`);
- loads your labels (`retrodebugger.loadSymbols`);
- sends your VS Code gutter breakpoints and the `.break` lines in your source (`retrodebugger.syncBreakpoints`), written to `<name>.breakpoints.txt`;
- starts the program by following its BASIC `SYS` line (`retrodebugger.start`).

To keep your RetroDebugger window layout with the project, set `retrodebugger.layoutsFile`, for example to `${workspaceFolder}/.rasterkick/rd-layouts.dat`.

Set `retrodebugger.machine` to `c64u` to run on a real C64 Ultimate through RetroDebugger.

Because RetroDebugger hands the program to the running window and exits, **Stop Emulator** does not close RetroDebugger.

## A custom command

Set `run.target` to `custom` and give `custom.command` and `custom.args`. The arguments can use `${prg}`, `${dbg}`, `${vs}`, `${projectDir}` and `${video}`. See [Settings](settings.md#custom-run-command).

## NTSC first

RasterKick defaults to NTSC: 263 raster lines × 65 cycles = 17095 cycles per frame. PAL is 312 × 63 = 19656. Code that fits an NTSC frame also fits a PAL one, not the other way round. Switch per project with `"video": "pal"` in `rasterkick.json`.

## Debugging in VS Code

To debug in VS Code (breakpoints, stepping, registers, memory), press **F5**: see [Debugging](debugging.md). Debugging in RetroDebugger arrives in M3; until then, Run in RetroDebugger and use its own debugger.
