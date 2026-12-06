# RasterKick examples

Two small Kick Assembler projects to try RasterKick on. Open this `examples` folder in VS Code with RasterKick installed (you need Java, Kick Assembler and VICE; **RasterKick: Doctor** checks).

| Project                        | What it is                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| [`raster-demo/`](raster-demo/) | Copper bars from a raster interrupt and a bouncing ball sprite, spread over three files. RUN/STOP returns to BASIC. NTSC first. |
| [`jam-demo/`](jam-demo/)       | A 30-line program with a bug that crashes the CPU (a JAM) after about a second, for **✨ Why did it crash?**.                   |

![raster-demo running in VICE](raster-demo/screenshot.png)

_The raster demo in VICE (captured through VICE's binary monitor)._

## A tour (raster-demo)

Open `raster-demo/main.asm`.

### Build and run

| Try                                                  | What happens                                                                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **⇧⌘B** (Ctrl+Shift+B)                               | Builds into `raster-demo/bin/`. The output shows the memory map.                                                                            |
| **Ctrl+F5**                                          | Builds and runs in VICE (NTSC, set in `rasterkick.json`). The status bar shows `▶ VICE · NTSC`; click it to switch to RetroDebugger or PAL. |
| Type `lda nosuchlabel` on a new line, **don't save** | Half a second later the error is underlined, from Kick Assembler itself. Hover it for **✨ Fix with \<agent\>**.                            |

### Find your way

| Try                                           | What happens                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| **F12** on `VIC_BORDER` (line 119)            | Opens `lib/c64.asm` at its definition: definitions are found across `#import`s. |
| **F12** on `ready` in `frame.ready` (line 30) | Jumps into the `frame: { … }` scope at the bottom.                              |
| **F12** on `!-` (line 78)                     | Jumps to the multi-label `!:` it means.                                         |
| **F2** on `move_ball` (line 36)               | Renames it at its definition and every call.                                    |
| **F2** on `VIC_BORDER`, type `BORDER`         | Renames it in `lib/c64.asm`, `lib/macros.asm` and `main.asm` at once.           |
| **⇧⌘O** (Ctrl+Shift+O)                        | The outline: labels, constants, `frame` and `ball_pos` with their inner labels. |

### Hover

| Hover                                    | Shows                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `lda` anywhere                           | What it does, the flags it sets, every addressing mode with opcode, size and cycles. |
| `VIC_RASTER` or `$d012`                  | VIC-II RASTER: the register's description.                                           |
| `SetColors` (line 21)                    | The macro's parameters and its comment.                                              |
| `start` (line 19), after a build         | The address it was assembled at.                                                     |
| `.encoding` (line 185), `sin` (line 199) | Kick Assembler's own description (read from your KickAss.jar).                       |

Typing `SetColors(` shows the parameters as you go; at the start of a line completion offers mnemonics and macros, after `ball_pos.` the labels inside it.

### Debug

| Try                                                                      | What happens                                                                                                           |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Click the gutter at line 34 (`jsr cycle_colors`), press **F5**           | Builds, starts VICE and stops there once per frame.                                                                    |
| **F11** (Step Into)                                                      | Into `cycle_colors`. **⇧F11** steps out again; **F10** steps over a line (a macro like `WaitNextLine()` is one step).  |
| **Variables**                                                            | Registers and flags, the raster line, every label with its value, the VIC-II registers. Double-click `A` to change it. |
| Right-click `step` in **Variables → Labels** → **Break on Value Change** | Stops whenever the ball moves.                                                                                         |
| Uncomment `// .break` (line 35)                                          | Kick Assembler's `.break` becomes a breakpoint the next time you press F5.                                             |
| Right-click in the editor → **Open Disassembly View**                    | The machine code with labels and source lines; step one instruction at a time.                                         |
| Add the condition `RL == $60` to a breakpoint in `irq`                   | It stops only on raster line $60 (VICE monitor expressions: `A == $10`, `X > 5`, …).                                   |

## The crash (jam-demo)

Open `jam-demo/main.asm` and press **F5**. After about a second the program crashes; the debugger stops on the bad instruction and offers **✨ Why did it crash?**, which sends the stop, the registers and the code around it to your AI agent. The agent can look further with RasterKick's tools (`rk_debug_state`, `rk_disassemble`, `rk_peek`). The answer is in the file's header comment, if you want to check it.

## With an AI agent

**RasterKick: Connect an AI Agent (MCP)…** gives Claude Code, Copilot, OpenCode, Codex CLI or Gemini CLI the `rk_*` tools. Things to ask it in this folder:

- "Build raster-demo and fix anything that's wrong."
- "How many cycles does the IRQ spend per bar line on NTSC?" (it uses `rk_explain_opcode`)
- "What does $d01a do and why do we write 1 to it?" (`rk_hw_reference`)
- "Where is free memory after the ball sprite?" (`rk_memory_map`)
- "Set a breakpoint at move_ball, continue, and tell me ball_pos.step." (debugger tools; it asks you before changing anything)
