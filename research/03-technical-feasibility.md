# 03: Technical feasibility: protocols, outputs, fork-or-build

Basis: official docs and public source, plus live tests on this Mac (KickAss 5.25, VICE 3.10 arm64, RetroDebugger 1.0.0). **[verified]** = confirmed live. Sample files from those tests: [`samples/`](samples/).

## 1. VICE binary monitor (the debug transport for VICE)

Doc: https://vice-emu.sourceforge.io/vice_13.html (Binary Monitor section).

- Enable: `-binarymonitor -binarymonitoraddress ip4://127.0.0.1:<port>` (default 6502). The text monitor (`-remotemonitor`, 6510) is a separate thing; disable it with `+remotemonitor`.
- **Frame:** request `02 | api=02 | len u32 (body) | reqid u32 | cmd u8 | body`; response `02 | api | len u32 | type u8 | err u8 | reqid u32 | body`. Little-endian. `reqid 0xffffffff` = unsolicited event. Errors: 00 ok, 01 not found, 02 bad memspace, 80 bad length, 81 bad param, 82 bad API, 83 unknown cmd, 8f failure.
- Memspace: 0 = main CPU, 1–4 = drives 8–11.

| Cmd               | Purpose                                                       |     | Cmd      | Purpose                                      |
| ----------------- | ------------------------------------------------------------- | --- | -------- | -------------------------------------------- |
| 01/02             | memory get/set (side-effects, start, end, memspace, bank)     |     | 71       | advance N instructions (flag: step over JSR) |
| 11/12/13/14/15    | checkpoint get/set/delete/list/toggle (exec/load/store, temp) |     | 72       | keyboard feed                                |
| 22                | condition set (monitor expression)                            |     | 73       | execute until return (**step out**)          |
| 31/32             | registers get/set (map ids via 83)                            |     | 81/82/83 | ping / banks / register ids                  |
| 41/42             | dump/undump snapshot                                          |     | 84 + 91  | **display get + palette → screen view**      |
| 51/52             | resource get/set (WarpMode, MachineVideoStandard…)            |     | 85       | VICE info (version)                          |
| aa / bb / cc / dd | exit (resume) / quit / reset / **autostart**                  |     | 86       | CPU history (3.10+)                          |

Events: `62` stopped(PC), `63` resumed, `61` JAM, plus `11` checkpoint and `31` registers pushed before a stop.

**Live behaviour on VICE 3.10 [verified]:**

- **Any command while running stops the machine.** VICE pushes `31` then `62`; you must send `aa` to resume. The debug adapter must treat "read memory while running" as pause→read→resume, or only allow reads while stopped.
- Checkpoint hit order: `63 → 11 → 31 → 62`. Step over: `ack → 63 → 31 → 62`.
- **Acks and events are not ordered relative to each other** [verified 2026-12-06]. The `aa` (exit) ack arrives ~1 ms _before_ VICE really leaves the monitor and sends `63`. A command sent in that window is handled first and VICE then resumes anyway. So: serialise commands, wait for `63` after `aa`, and take running/stopped state from the event stream (`62`/`61` stopped, `63` resumed), never from acks.
- **Temporary checkpoints race with exit** [verified 2026-12-06]. A temporary checkpoint hit before the `aa` ack is followed by a second `63`: VICE resumes past it. `ViceSession` therefore sets normal checkpoints and deletes "temporary" ones itself on their first hit.
- A full 64 KiB memory get (`01`) reports length 0 in its u16 length field.
- `dd` autostart and `cc` reset sent while running first stop the machine (`31`/`62`), then VICE resumes by itself (`63`).
- Checkpoint conditions accept `A == $10`, `X > 5`, `RL == $80` (raster line) and `@io:$d012 == $80` (memory in a bank); measured exact on VICE 3.10.
- Checkpoint set (`12`) answers with a `11` checkpoint-info frame, not `12`. Checkpoint list (`14`) sends one `11` per checkpoint, then `14`.
- `84` display returned 136,781 bytes (full borders, 8-bit indexed).
- Version 3.10.0.0, 10 registers, banks: default/cpu/ram/rom/io/cart.
- Clients must ignore unknown trailing bytes: fields get appended without an API bump.
- Probe scripts: [`samples/vice-binmon-probes/`](samples/vice-binmon-probes/).

**Oddity:** the VICE 3.10 build on this Mac has a `-mcpserver` flag that mainline VICE doesn't appear to have (maybe a fork such as barryw/vice-mcp; UNVERIFIED). Its default port 6510 **collides with `-remotemonitor`**. `doctor` should detect the VICE flavour via `-help` / cmd `85`.

## 2. Kick Assembler 5.25 outputs [verified]

| Flag                                                     | Output                                                                        | Used for                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `-debugdump`                                             | `<name>.dbg` (C64Debugger XML)                                                | **the source map**: sources, segments, blocks (address range ↔ file/line/col), labels, `.break`, `.watch` |
| `-vicesymbols`                                           | `<name>.vs` (`al C:80e .start`, `break 819`, `watch d021`)                    | VICE `-moncommands`, RetroDebugger `-symbols`                                                             |
| `-symbolfile`                                            | `.sym` (KickAss source)                                                       | `.import source` between builds                                                                           |
| `-bytedump`                                              | `ByteDump.txt`                                                                | address/bytes/source listing view                                                                         |
| `-showmem`                                               | memory map on stdout                                                          | memory-map view, overlap detection                                                                        |
| `-asminfo <sel>` + `-asminfofile f` / `-asminfotostdout` | `[version] [libraries] [directives] [ppdirectives] [files] [syntax] [errors]` | LSP: diagnostics, semantic tokens, completion data                                                        |
| `-noeval`, `-replacefile orig tmp`, `-nooutput`          |                                                                               | on-type checking of **unsaved** buffers                                                                   |

`.dbg` quirks:

- The `Labels` header declares 10 columns but **rows have 8**: `SEG,ADDR,NAME,FILE_IDX,L1,C1,L2,C2`. Parse by position.
- **File indices change between runs** (autoinclude was 0 in one run and 1 in another). Always resolve them through `<Sources>`.
- Lines/cols are 1-based. `.const` values are absent.

Sample: [`samples/kickass-5.25-outputs/main.dbg`](samples/kickass-5.25-outputs/main.dbg).

`asminfo [syntax]` gives token types + ranges (label, symbolReference, mnemonic, directive, functionCall, macroExecution, pseudoCommandExecution, comment, operator) but **no definition↔reference links and no scopes**. It covers semantic tokens and diagnostics, but **navigation needs our own parser**. `-noeval` still reports "Unknown symbol" errors. Java 8+ suffices (class major version 52).

## 3. Existing debug adapters

|                          | vs64 (`rosc.vs64`)                                                                      | vscode-cc65-debugger                               | paulhocker    | CaptainJiNX |
| ------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------- | ----------- |
| License                  | Apache-2.0                                                                              | MIT, **bundles GPL-3 MinTTY**                      | MIT           | MIT         |
| Size                     | ~17.4k lines JS                                                                         | ~11.8k TS                                          | ~12.5k TS     | ~250 JS     |
| DAP                      | yes: VICE, built-in 6502 emu, X16, Denise; KickAss `.dbg` reader (`debug_info_kick.js`) | yes: typed codec `binary-dto.ts`, cc65 `.dbg` only | **no**        | **no**      |
| VICE client separability | medium (`src/debugger/debug_vice.js`, 1718 lines, module aliases)                       | **good** (clean typed codec)                       | n/a           | n/a         |
| Activity                 | **active** (2026-11-28, 189★)                                                           | stale (2025-02)                                    | low (2025-07) | light       |

Other references: MihaMarkic/vice-bridge-net (C#, MIT), vinej/C64_Prog8Debugger (Python DAP, MIT).

## 4. Language servers

| Project                                                            | Def | Refs         | Rename | Completion | Sem. tokens | How                                              |
| ------------------------------------------------------------------ | --- | ------------ | ------ | ---------- | ----------- | ------------------------------------------------ |
| **cybersorcerer/kickass_ls** (Go, Apache-2.0, darwin-arm64 binary) | ✔   | ✔ cross-file | ✘      | ✔          | ✔           | own parser, formatting, hover, C64 register data |
| paulhocker (TS)                                                    | ✔   | ✔            | ✘      | ✔          | ✘           | own parser + asminfo                             |
| vs64                                                               | ✔   | ✔            | ✘      | ✔          | ✘           | regex + build-time asminfo                       |
| CaptainJiNX                                                        | ✘   | ✘            | ✘      | ✘          | ✘           | asminfo errors only                              |

**Nobody implements rename.** Best design: KickAss asminfo for authoritative diagnostics/tokens **plus** our own parser for symbols and scope.

## 5. Licensing

- **vs64 (Apache-2.0):** reading and borrowing are fine, but keep the headers and add change notices.
- **cc65-debugger:** copying only `binary-dto.ts` and the grip files is clean MIT. **Don't bring MinTTY (GPL-3).**
- **kickass_ls (Apache-2.0):** OK as an optional sidecar binary.
- **VICE (GPL-2):** spawn it only; never bundle.
- **RetroDebugger (no clear license):** launch it and talk to it over its sockets only; never vendor its code.
- **KickAss.jar:** freeware with its own terms. Never bundle it; ask for its path.

## 6. macOS gotchas

- Spawn **`vice-arm64-gtk3/bin/x64sc`** (a bash wrapper that sets `PROGRAM` + `VICE_INITIAL_CWD`). Launching `VICE.app/Contents/MacOS/VICE` directly prompts for an emulator and falls back to `~` as cwd. Always use absolute paths. `open -a` loses args and the process handle.
- VICE.app and RetroDebugger are **not notarized**, so Gatekeeper/quarantine applies. `doctor` should detect `com.apple.quarantine` and tell the user how to clear it.
- `/usr/bin/java` is a stub. Resolve Java in this order: setting → `JAVA_HOME` → `/usr/libexec/java_home`.
- "Retro Debugger.app" has spaces. Always spawn with an **argument array and `shell:false`** (existing extensions use `shell:true` + quoting).
- For reproducible runs use `-default` or `-config <file>`; the user's `~/.config/vice/vicerc` otherwise leaks in.
- Autostart: `-autostartprgmode 1` (inject, fastest), `-autostart-warp`, `-initbreak`. NTSC/PAL: `-ntsc`/`-pal` or resource `MachineVideoStandard`. Use `-jamaction` so a JAM doesn't open a modal dialog.

## 7. Recommendation (→ [ADR-001](../spec/adr/001-build-from-scratch.md))

**Build a new extension in TypeScript, using the others as references, not a fork.**

- The vs64 fork would mean carrying 17k lines of multi-toolchain IDE (ninja, CMake, cc65, LLVM, Rust) to use ~2k.
- paulhocker and CaptainJiNX have no debugger to inherit.
- cc65-debugger's GPL bundle makes a wholesale fork messy.

Port the VICE codec idea from cc65-debugger (MIT), cross-check behaviour against vs64, and keep RasterKick MIT.
