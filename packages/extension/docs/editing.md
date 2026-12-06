# Editing Kick Assembler

RasterKick understands your source: labels, scopes, `.namespace`s, macros, functions, pseudo-commands, multi-labels (`!:`, `!+`, `!-`) and every file you `#import`. It works the same way in the main file and in the files it imports.

## Problems while you type

RasterKick checks the project with Kick Assembler half a second after you stop typing, including your unsaved changes, and shows the problems in the editor and the Problems panel, exactly as a build would. It assembles into a temporary folder: `bin/` is not touched and nothing is saved.

Turn it off with `rasterkick.check.onType`; change the delay with `rasterkick.check.delay`. A build (⇧⌘B) still replaces the problems with its own.

## Navigation

| Action                                     | How                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Go to definition                           | F12, or Cmd/Ctrl+click a label, constant, macro or `outer.inner`. On `#import "file"`, opens the file. |
| Find all references                        | ⇧F12                                                                                                   |
| Rename                                     | F2. Renames every use, in every imported file. Refuses a name that is already taken.                   |
| Outline / breadcrumbs / Go to Symbol (⇧⌘O) | Labels, constants, macros; scoped labels (`player: { x: … }`) are nested.                              |
| Go to Symbol in Workspace (⌘T)             | Every `.asm` file in the workspace.                                                                    |
| Highlight                                  | Clicking a name highlights its other uses in the file.                                                 |

Multi-labels: F12 on `!+`, `!-` or `!loop-` jumps to the multi-label it means.

## Hover

| Over                                 | Shows                                                                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| A mnemonic (`lda`)                   | What it does, the flags it changes, and every addressing mode with opcode, size and cycles (`+1` when crossing a page). |
| A label                              | Its doc comment (the `//` lines above it), the file it is in, and its address from the last build.                      |
| A constant (`.const BORDER = $d020`) | The value in decimal, hex and binary, and the hardware register it names (`VIC-II EXTCOL: Border color`).               |
| A number (`$d012`)                   | Decimal / hex / binary, and the VIC-II, SID or CIA register or memory area at that address.                             |
| A macro or function                  | Its parameters and doc comment.                                                                                         |
| A directive (`.fill`)                | Kick Assembler's description and an example.                                                                            |
| A built-in (`sin`, `LoadSid`, `PI`)  | What library it comes from and how many arguments it takes.                                                             |

Directive and built-in descriptions are read from your own `KickAss.jar` the first time, then cached.

## Completion

- At the start of a line: mnemonics, your macros and pseudo-commands, `BasicUpstart2`.
- After a mnemonic or in an expression: labels and constants visible from there (innermost scope first), Kick Assembler's built-in functions and constants.
- After `.`: directives at the start of a statement; the inner labels of a scoped label or namespace after a name (`player.`, `gfx.`).
- After `#`: preprocessor directives.
- Macros and functions insert their parameters as placeholders. Typing `(` or `,` shows which parameter you are on.

## Library directories

Imports are found next to the importing file, then in `rasterkick.kickass.libdirs` and the `libdirs` of the project's `rasterkick.json`, the same places Kick Assembler looks.
