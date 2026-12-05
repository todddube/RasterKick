# ADR-002: Two debug backends (VICE, RetroDebugger) behind one DAP adapter

- **Status:** Proposed (2026-12-05)

## Context

The owner uses both VICE (3.10 arm64) and RetroDebugger (1.0.0). RetroDebugger has a richer debugging UI of its own: source view from `.dbg`, raster breakpoints, VIC editor, memory plots. It also has a WebSocket server and an MCP server. VICE is the reference emulator and has a well-documented binary monitor.

Existing extensions only _launch_ RetroDebugger.

## Decision

1. A single debug type, `rasterkick`, with a `backend` field. The default comes from the `rasterkick.debug.backend` setting.
2. Both backends implement `DebugBackend` ([architecture](../01-architecture.md)). Missing capabilities are reported, then either emulated in the adapter (step-out and conditions on RD, raster breakpoints on VICE) or hidden.
3. RetroDebugger has two modes, selected by `retrodebugger.mode`:
   - **`launchOnly`**: spawn/`-pass` with `-prg -debuginfo -symbols -breakpoints`. Needs nothing enabled in RD. Debugging happens in RD's UI.
   - **`live`**: the VS Code debugger over `ws://127.0.0.1:3563/stream`. Needs RD's WS server, which RasterKick offers to enable with consent and a backup.
4. The KickAss `.dbg` is the single source map for both.

## Consequences

- There are two transports to test. The integration tests run against real emulators locally (opt-in).
- RD features beyond DAP (VIC editor, memory plot) stay in RD's own UI; we don't replicate them.
- If RD's WS API changes, only `backends/retrodebugger` changes. Capability probing at connect time protects users on older or newer RD builds.
