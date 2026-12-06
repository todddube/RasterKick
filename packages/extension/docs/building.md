# Building

**⇧⌘B** (Ctrl+Shift+B) or **RasterKick: Build** assembles the project with Kick Assembler in the background. Problems go to the editor and the Problems panel, with exact ranges, also in imported files. The output panel shows the memory map. RasterKick never empties `bin/`; it only replaces its own files there.

The project is found from the file you have open: `rasterkick.json` (if there is one), else `main.asm`, else `<folder name>.asm`, else the only `.asm` in the folder.

## After a build: post-build steps

Steps in `rasterkick.json` run in order after every successful build, for example to pack the program or put it on a disk image. **RasterKick: Add Post-Build Step…** adds one for you:

| Preset                 | Makes                                                                  |
| ---------------------- | ---------------------------------------------------------------------- |
| Pack with exomizer     | `bin/<name>-packed.prg`: self-extracting, starts at the BASIC SYS line |
| Make a .d64 disk image | `bin/<name>.d64` with the program on it (VICE's c1541)                 |
| Custom command…        | Anything else                                                          |

```jsonc
{
  "main": "main.asm",
  "postBuild": [
    {
      "name": "pack",
      "run": "exomizer",
      "args": ["sfx", "sys", "-q", "-o", "${outDir}/${name}-packed.prg", "${prg}"],
    },
    {
      "name": "disk",
      "run": "c1541",
      "args": ["-format", "${name},rk", "d64", "${outDir}/${name}.d64", "-write", "${prg}", "${name}"],
    },
  ],
}
```

- `run`: `exomizer`, `c1541`, `petcat` (found the same way as the other tools; see **RasterKick: Doctor**), any program on your PATH, or a path relative to the project.
- `args`: one argument per item; there is no shell, so nothing needs quoting. Variables: `${prg}` (the built program), `${name}` (its name without `.prg`), `${outDir}`, `${dbg}`, `${vs}`, `${projectDir}`, `${video}` (`ntsc` / `pal`).
- A failing step stops the ones after it and is reported; the build itself still counts as successful.

## The memory map

**RasterKick: Show Memory Map** opens a panel with the whole 64 KiB: the C64's fixed areas (zero page, stack, screen, BASIC and KERNAL ROM, I/O) and, on top, where the last build put every block, coloured by segment. It lists:

- **overlaps** between blocks;
- blocks in **special areas** (I/O, ROM, screen, stack…), which need the right `$01` banking or are a mistake;
- **free RAM** in $0801–$9FFF and $C000–$CFFF.

Click a block to go to its source. The panel refreshes after every build. AI agents get the same with the `rk_memory_map` tool.

## rasterkick.json

Optional, next to your sources. Everything in it overrides the settings for this project:

```jsonc
{
  "main": "main.asm",
  "outDir": "bin",
  "video": "ntsc",
  "libdirs": ["../C64-Standards/include"],
  "defines": ["DEBUG"],
  "kickassArgs": ["-warningsoff"],
  "run": { "target": "vice" },
  "debug": { "backend": "vice" },
  "postBuild": [],
}
```

**RasterKick: Create Project File** writes one for the open project.
