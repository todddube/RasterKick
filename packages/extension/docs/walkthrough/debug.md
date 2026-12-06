# Debug

Click in the gutter next to a line of code to set a breakpoint, then press **F5**.

RasterKick builds the project, starts VICE and stops at your breakpoint. Then:

- **F10** steps over a line (a whole macro is one step), **F11** steps into a `jsr`, **⇧F11** steps out.
- **Variables** shows the registers, flags and raster line, every label with its value, and the VIC-II registers.
- Right-click a label in **Variables** to break when its value changes.
- `.break` and `.watch` in your source work too.

[Debugging guide](../debugging.md)
