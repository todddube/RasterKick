# Build

Open a `.asm` file and press **⇧⌘B** (macOS) or **Ctrl+Shift+B**.

- Errors and warnings go to the **Problems** panel at the exact spot, including inside `#import`ed files.
- The memory map and `.print` output go to the **RasterKick** output channel.
- Output goes to `bin/` (`.prg`, plus `.dbg` and `.vs` for debuggers). RasterKick never empties it.

RasterKick builds the project's main file: `main.asm`, else `<folder>.asm`, else the only `.asm`. To choose it yourself, add a `rasterkick.json` with `"main"`.
