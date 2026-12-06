# Debugging (VICE or RetroDebugger)

Press **F5** in a Kick Assembler file. RasterKick builds the project, starts VICE with its binary monitor, sets your breakpoints, then loads and runs the program. You need no `launch.json` for this.

If the build fails, nothing starts and you are offered the Problems panel.

## Breakpoints

| Kind                         | How                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Line                         | Click in the gutter. A breakpoint on a label, comment or blank line moves to the next line with code. A line that a macro expands into several places stops at each.                                                                                                |
| Conditional                  | Right-click a breakpoint → **Edit Condition**. The condition is a VICE monitor expression, for example `A == $10`, `X > 5`, `RL == $80` (raster line $80) or `@io:$d020 == $02` (a byte in the I/O bank).                                                           |
| `.break` in source           | Kick Assembler's `.break` directive stops there; `.break "A == $10"` with a condition. Turn this off with `"useDirectives": false`.                                                                                                                                 |
| `.watch` in source           | `.watch $d021`, `.watch $0400,$07e7,"store"`: stops on a read or write.                                                                                                                                                                                             |
| Data breakpoint (watchpoint) | In **Variables → Labels**, right-click a label → **Break on Value Change** (also **Break on Value Read** / **Access**).                                                                                                                                             |
| Raster line                  | **Breakpoints** view → **+** (Add Function Breakpoint) → `raster $32` (or `raster 50`), or **RasterKick: Add Raster Breakpoint…**. Stops at the first instruction while the beam is on that line, every frame; **Continue** goes on to the next frame. No slowdown. |
| Label                        | **Breakpoints** view → **+** → a label name (`move_ball`), or an address (`$0810`).                                                                                                                                                                                 |
| Instruction                  | In the **Disassembly** view, click the gutter.                                                                                                                                                                                                                      |

Watchpoints (`.watch` and data breakpoints) are armed when your program starts, at the address its BASIC `SYS` line jumps to. Otherwise the KERNAL's boot and load, which write `$D020`, `$D021` and screen memory, would trip them.

## Stepping

| Button        | What it does                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Step Over** | Runs to the next source line, over `jsr`. A line that assembles to several instructions (a macro, a pseudo-command) is one step. |
| **Step Into** | Runs to the next source line, into `jsr`.                                                                                        |
| **Step Out**  | Runs until the current subroutine returns (`rts` / `rti`).                                                                       |
| **Pause**     | Stops wherever the CPU is.                                                                                                       |

In the **Disassembly** view (right-click in the editor → **Open Disassembly View**), the step buttons step one instruction at a time.

## What you can see

- **Call stack:** the current routine, named after the nearest label (`outer+2`). The callers marked _(from stack)_ come from return addresses on the 6510 stack. The CPU keeps no record of calls, so data pushed with `pha` can occasionally show up as an extra frame.
- **Variables:**
  - **Registers:** PC, A, X, Y, SP, the flags (`NV-BDIZC`, set flags in capitals), the raster line and cycle. Double-click a register to change it.
  - **Labels:** every label in your program, with its address and the byte stored there. Double-click one to change the byte.
  - **Hardware:** `$01`, VIC-II registers and the CIA 2 VIC bank. These are read without side effects.
- **Memory:** click the binary icon next to a register or label to open it in the hex editor. Edits are written to the C64.
- **Hover:** hover a label in the editor to see its address and value.
- **Debug Console:** type a label, a register or an address (`$d020`) to see its value.

## The C64 view

While debugging, **Run and Debug** shows a **C64** view: the emulator's screen, refreshed at every stop, and the VIC-II in plain words (graphics mode, bank, screen and charset addresses, colours, raster IRQ line) with a table of the sprites that are on.

- **Capture** grabs the screen now, also while the program runs (VICE pauses for a moment).
- **Live** refreshes it about four times a second while running.
- **Full frame** shows the whole border area; **Save PNG** saves it (2×).

A **CPU JAM** (the 6510 hit a KIL opcode, often after jumping into data) stops the debugger as an exception, at the address where it happened, and offers **✨ Why did it crash?**, which hands the stop to your AI agent. **✨ Explain Current State** in the debug toolbar does the same for any stop. Agents can also read and drive the session themselves: see [AI agents](ai-agents.md).

## RetroDebugger

The same debugger works in RetroDebugger: set `rasterkick.debug.backend` to `retrodebugger` (or `"debug": { "backend": "retrodebugger" }` in `rasterkick.json`, or `"backend": "retrodebugger"` in a launch configuration) and press **F5**. RetroDebugger's own window opens next to VS Code with its views (memory, VIC-II, sprites, source from the `.dbg`), while VS Code steps and stops at your breakpoints. `rasterkick.retrodebugger.headless` runs it without its window.

- RasterKick starts RetroDebugger with its WebSocket server switched on for that run (`--mcp-server`). **Your RetroDebugger settings are not changed.** If a RetroDebugger with its WebSocket server on is already running, RasterKick uses that one and leaves it open when you stop.
- Raster breakpoints (`raster $32`) are RetroDebugger's own.
- Differences from VICE: breakpoints can't have conditions; of the registers only PC can be changed; **Step Out** is done by RasterKick (a breakpoint after the `jsr` that called the routine).
- RetroDebugger's WebSocket server listens on port 3563 **on all network interfaces**, not only this computer, while it runs. Use it on networks you trust.

## launch.json

You only need one for non-default options. **Run → Add Configuration… → RasterKick** adds:

```jsonc
{
  "type": "rasterkick",
  "request": "launch",
  "name": "Debug in VICE",
  "stopOnEntry": false,
}
```

| Option          | Default           | Meaning                                                                                   |
| --------------- | ----------------- | ----------------------------------------------------------------------------------------- |
| `main`          | the active editor | Any `.asm` file of the project to build and debug.                                        |
| `build`         | `true`            | Build before debugging. `false` uses the last build.                                      |
| `program`       |                   | Debug this `.prg` instead of building. Add `debugInfo` (its `.dbg`) for source debugging. |
| `stopOnEntry`   | `false`           | Stop at `entry` when the program starts.                                                  |
| `entry`         | `start`           | Label or `$address` for `stopOnEntry`.                                                    |
| `useDirectives` | `true`            | Use `.break` and `.watch` from the source.                                                |
| `video`         | from the project  | `ntsc` or `pal`.                                                                          |
| `viceArgs`      | `[]`              | Extra VICE arguments, after `rasterkick.vice.args`.                                       |

Settings that apply: `rasterkick.vice.path`, `rasterkick.vice.args`, `rasterkick.vice.warpOnLoad`, `rasterkick.video.standard`, `rasterkick.debug.trace` (logs every VICE monitor message to the Debug Console, useful in a bug report).

Source-level debugging needs the `.dbg` file, which RasterKick builds by default (`rasterkick.build.debugArtifacts`).

## Not yet

- Attaching to a VICE you started yourself.
- Stepping through 1541 drive code (`.segment … dest="DISKDRIVE"`).
