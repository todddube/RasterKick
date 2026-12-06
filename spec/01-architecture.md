# RasterKick: architecture

## Stack

- **TypeScript**, Node ≥ 20, VS Code engine **`^1.105`** (needed for `registerMcpServerDefinitionProvider` + `when`). Bundled with esbuild.
- **No native dependencies.** The WebSocket client is `ws` (pure JS); the VICE monitor client uses `node:net`. This keeps one universal VSIX for every OS and CPU.
- Monorepo (npm workspaces). `core` has no `vscode` import, so it can be reused by a CLI and by tests.

```
RasterKick/
├─ packages/
│  ├─ core/                 # no vscode dependency
│  │  ├─ toolchain/         # discovery (doctor), tools.json, per-OS paths
│  │  ├─ kickass/           # build runner, arg builder, asminfo parser, .dbg parser, .vs writer
│  │  ├─ project/           # project detection, rasterkick.json schema
│  │  ├─ backends/
│  │  │  ├─ DebugBackend.ts # the interface below
│  │  │  ├─ vice/           # binary monitor codec + client + process launcher
│  │  │  └─ retrodebugger/  # WebSocket client + -pass launcher + breakpoint-file writer
│  │  ├─ c64/               # register maps (VIC/SID/CIA), NTSC/PAL timing tables, opcode table
│  │  ├─ ultimate/          # Ultimate REST/FTP client
│  │  └─ ai/                # tool implementations (rk_*), agent adapters, prompt/context builders
│  ├─ language-server/      # LSP (vscode-languageserver), parser, symbol index, asminfo diagnostics
│  ├─ debug-adapter/        # DAP (@vscode/debugadapter), runs inline in the extension host by default
│  ├─ mcp-server/           # stdio MCP entry (`mcp.js`): bridges to the running VS Code window via a local socket/pipe + token; headless-core fallback when no window
│  ├─ agent-plugin/         # plugin.json (Agent Plugins 1.0) + .claude-plugin/ + skills/ + mcp.json
│  ├─ extension/            # VS Code client: commands, tasks, views, status bar, Setup webview (@vscode-elements), LM tools, MCP provider, agent adapters
│  └─ cli/                  # (later) `rasterkick build|run|doctor`
├─ grammars/kickass.tmLanguage.json
├─ test/fixtures/           # tiny .asm projects + golden .dbg/.vs/asminfo (from research/samples)
└─ docs/
```

## Data flow

```
 .asm ──► LSP: parser + symbol index ─────────────► defs/refs/rename/completion
   │      └─ KickAss -noeval -asminfo (debounced) ─► diagnostics + semantic tokens
   │
   └─► Build task: KickAss -debugdump -vicesymbols -showmem ─► bin/*.prg  *.dbg  *.vs
                                                         │
                                          SourceMap(.dbg) ┤  file:line ↔ address, labels, .break/.watch
                                                         ▼
                       Debug adapter (DAP) ── DebugBackend ──┬─ ViceBackend ── TCP binary monitor ── x64sc
                                                             └─ RetroDebuggerBackend ── ws://…:3563 ── Retro Debugger
                                                                                     └─ -pass (reload)
```

## The `DebugBackend` interface (core/backends)

The debug adapter talks only to this interface. Each backend reports what it can do through `capabilities`, and the adapter uses that to show or hide UI and to decide what it must emulate.

```ts
interface BackendCapabilities {
  conditionalBreakpoints: boolean; // VICE yes; RD: the adapter emulates it
  rasterBreakpoints: boolean; // RD native; VICE emulated
  stepOut: boolean; // VICE 0x73; RD emulated
  registerWrite: 'all' | 'pc' | 'none';
  memoryBanks: string[]; // e.g. ['cpu','ram','rom','io','cart']
  screen: boolean;
  drive1541: boolean;
  readWhileRunning: boolean; // VICE: false (any command pauses)
}

interface DebugBackend {
  readonly kind: 'vice' | 'retrodebugger';
  capabilities: BackendCapabilities;
  launch(opts: LaunchOptions): Promise<void>; // spawn emulator + connect
  attach(opts: AttachOptions): Promise<void>; // connect to a running one
  load(prg: Artifacts, mode: 'reset' | 'inject'): Promise<void>;
  pause(): Promise<StopInfo>;
  resume(): Promise<void>;
  stepInstruction(): Promise<StopInfo>;
  stepOver(): Promise<StopInfo>;
  stepOut(): Promise<StopInfo>;
  setBreakpoints(bps: BreakpointSpec[]): Promise<BreakpointResult[]>; // exec | raster | load | store
  readRegisters(): Promise<Registers>;
  writeRegister(r: RegName, v: number): Promise<void>;
  readMemory(addr: number, len: number, bank?: string): Promise<Uint8Array>;
  writeMemory(addr: number, data: Uint8Array, bank?: string): Promise<void>;
  screenshot?(): Promise<IndexedImage>;
  on(event: 'stopped' | 'resumed' | 'jam' | 'exited' | 'output', cb: (e: any) => void): void;
  dispose(opts: { killEmulator: boolean }): Promise<void>;
}
```

### ViceBackend

> **Shipped in M2** as `core/src/vice/` (`protocol.ts` codec, `monitor.ts` connection, `session.ts` state machine) plus the DAP adapter in `extension/src/debug/viceDebugSession.ts`. It talks to `ViceSession` directly for now; the `DebugBackend` interface is introduced when the RetroDebugger backend (M3) needs it. VICE 3.10 behaviour it relies on: research/03 §1.

- **Codec:** frame encode/decode, a request-id map, and an event stream. Port the _design_ of `vscode-cc65-debugger/src/dbg/binary-dto.ts` (MIT, typed). Cross-check behaviour against vs64's `debug_vice.js`.
- **Launch:**
  - Spawn the resolved `x64sc` (the `bin/` wrapper on macOS) with an argument array and `shell:false`.
  - Arguments: `-binarymonitor -binarymonitoraddress ip4://127.0.0.1:<freePort> +remotemonitor -autostartprgmode 1 -jamaction <n> -<ntsc|pal> [-config <rasterkick vicerc>] [-moncommands x.vs] <user extra args>`.
  - Connect with retry and backoff (up to 10 s).
- **Pause-on-command rule:** VICE pauses whenever it receives a command. The backend tracks a `running` state. Any read while running becomes pause → read → resume. It surfaces this to the UI as `readWhileRunning: false`, so views refresh only while stopped unless the user opts in to "live peek".
- **Raster breakpoints:** a store/exec checkpoint over the program's code range is too expensive. Instead, use a checkpoint on `$d012` read with the condition `RL == N`, using VICE's monitor expression for raster line. **Spike S3** confirms that the expression syntax works on 3.10.
- **Register ids:** always map them through command `83`; never hard-code them.

### RetroDebuggerBackend

> **Shipped in M3** as `core/src/retrodebugger/session.ts` behind `core/src/debug/backend.ts` (`DebugBackend`, implemented by `ViceSession` too). Differences from the plan below: the WS server is turned on per run with `--mcp-server` / `--mcp-headless`, so no settings edit or consent dialog is needed; `load` is not used (it clears breakpoints and runs at once): the program is injected and started with `RUN` through the keyboard buffer.

- **Launch:** `"Retro Debugger" [-pass] -c64|-c64u -wait <ms> -prg <abs> -debuginfo <abs.dbg> -symbols <abs.vs> -breakpoints <generated.brk> [--layouts-file <abs>] [-unpause] [-autojmp|-alwaysjmp|-jmp addr] [passthrough VICE args e.g. -ntsc]`.
- **Connect:** `ws://<host>:<port>/stream`, then:
  1. `server/hello` and `server/capabilities`.
  2. `server/events/subscribe` for `breakpoint`, `emulation.paused`, `emulation.continued`, `emulation.reset`, `media.loaded`.
- **Fallback if events are missing in 1.0.0:** poll `c64/cpu/status` at 20 Hz while running. The capability probe decides.
- **Step out:** read SP and the stack, set a temporary breakpoint at the return address + 1, then continue.
- **Conditional breakpoints:** evaluated in the adapter. On a hit it reads the registers and memory needed, then auto-continues if the condition is false. This works but is slow, so the UI warns about it.
- **Requires the WS server enabled.** If the connection fails, offer "Enable RetroDebugger WebSocket server". After explicit consent, this sets `RunDebuggerServerWebSockets: true` in `~/Library/RetroDebugger/settings.hjson` after writing a `.bak`, and the app must be restarted.
- **Run-only mode** (no WS): launch and reload via `-pass` still work. Breakpoints come from the generated `-breakpoints` file, and debugging happens in RetroDebugger's own UI. This is the "configure it like the old extensions" path and must always work.

### SourceMap (`.dbg` parser)

- **Parse the label rows by position.** The header declares 10 columns but each row has 8.
- **Resolve file indices through `<Sources>` on every build.** They change between runs.
- Builds `file → line → [addrRanges]` and `addr → {file,line,col}`, labels with segment, and `.break`/`.watch` lists.
- Handles segments with `dest="DISKDRIVE"`, which map to drive memspace 1.
- `KickAss.jar:/…` sources map to a read-only virtual document provider (`rasterkick-jar:`), so you can step through `autoinclude.asm` too.
- Golden-file tests use `research/samples/kickass-5.25-outputs/`.

### Language server

> **Shipped in M2.** Parser and index in `core/src/lang` (`lexer.ts`, `parser.ts`, `program.ts`); LSP in `packages/language-server` (`features.ts` pure, `server.ts` wiring), bundled as `dist/server.js` and started over IPC. **Change from the plan below:** on-type diagnostics run in the extension (`BuildService.check`), not the server, so build and on-type problems share one collection. Diagnostic latency (S5): ~250 ms per full run, no helper JVM needed.

- **Parser:** a hand-written lexer plus a recursive-descent parser for directives and scopes. It is error-tolerant and works per file, with an import graph that resolves `-libdir`s.
- **Symbol index:** symbols are keyed by scope path (`.namespace` / `{}` labels / macro scopes).
- **Rename:** uses the index, refuses on ambiguity, and also rewrites `label.sub` qualified references.
- **Diagnostics:** spawn KickAss with `-noeval -replacefile <orig> <tmp> -asminfo errors|files|syntax -asminfotostdout -nooutput`.
  - Debounce at 400 ms and cancel any in-flight run.
  - Map errors to whichever file `[files]` says, so errors in imported files show up too.
  - The JVM startup cost (~300–500 ms) is acceptable at this debounce. A persistent JVM daemon (a small Java helper that keeps the KickAss classes loaded) is an M4 optimization; **spike S5**.
- **Static data:** opcode and register hover tables are written fresh from the `c64-agent-kit` hardware skill content. CaptainJiNX's MIT JSON is a cross-check, with attribution if any of it is reused.

### Process management

- Use one `ProcessManager` for every spawn. Always pass an argument array with `shell:false`. Kill the whole process tree on dispose. Pipe stdout and stderr to the "RasterKick" output channel.
- **Free-port allocation** for the VICE monitor makes parallel sessions possible. RetroDebugger uses one configured port.
- On macOS, detect the `com.apple.quarantine` xattr on the app bundles and point the user to Doctor's fix-it text. Never run `xattr -d` silently.

### Ultimate client

- Two transports:
  - **REST**:
    - Probe `GET /v1/version` and `/v1/info`; firmware ≥ 3.11 is required.
    - Deploy with `POST /v1/runners:run_prg` (application/octet-stream).
    - Peek and poke with `machine:readmem` / `machine:writemem` (≤ 128 bytes per PUT; use POST for more).
    - Send `X-Password` when set (firmware ≥ 3.12).
    - Treat 203 as success.
    - Gate U64-only calls (debugreg, input, streams).
  - **FTP** to `/Usb0/Dev/` as a fallback.
- The host and password are stored in VS Code **SecretStorage**, never in settings.json.
- **S6:** check the owner's firmware via `/v1/info`.

## Testing

- **Unit:** the `.dbg` / asminfo / `.vs` parsers (golden files), the VICE codec (byte-level fixtures), the parser and the symbol index.
- **Integration (local, opt-in via an env var):** spawn the real VICE 3.10 headless (`-console -warp`), run the fixture programs, and assert stop positions. Do the same for RetroDebugger when it is installed.
- **Extension:** `@vscode/test-electron` smoke tests: build, run, and the first stop.
- **CI:** GitHub Actions on macOS, Windows and Linux runs unit tests only (no emulators). Packaging is checked with `vsce package` and `ovsx` in dry-run mode.
