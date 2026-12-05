# ADR-001: Build a new extension; use existing ones as references, don't fork

- **Status:** Proposed (2026-12-05)
- **Context:** [research/02](../../research/02-marketplace-survey.md), [research/03](../../research/03-technical-feasibility.md)

## Options

| Option                                             | For                                                                   | Against                                                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Fork `captainjinx.kickass-c64` (installed, MIT) | Tiny, readable, MIT                                                   | ~250 lines; no DAP, no navigation, sync spawn, `shell:true`. We would rewrite ~95% of it                                                                                 |
| B. Fork `paulhocker` (MIT)                         | Best KickAss editing                                                  | No debugger; stalled since 2024; ~12.5k lines to learn; GitLab                                                                                                           |
| C. Fork `vs64` (Apache-2.0)                        | Real VICE DAP, very active                                            | ~17k-line multi-toolchain IDE (ninja, CMake, cc65, LLVM, Rust). We need ~2k lines of it. Weak KickAss. We'd carry Apache notices and diverge from a fast-moving upstream |
| D. Contribute to vs64 instead                      | No new extension to maintain                                          | Their priorities differ (multi-toolchain). RetroDebugger WS + NTSC timing + deploy are unlikely to land as we want                                                       |
| **E. New TS extension, borrowing designs**         | One focused codebase, MIT, both backends first-class, own language id | More initial work (~10–12 weeks to 1.0)                                                                                                                                  |

## Decision

**E.**

- Port the VICE binary-monitor codec _design_ from cc65-debugger's `binary-dto.ts` (MIT; copying is fine with attribution, but avoid its bundled GPL MinTTY).
- Validate behaviour against vs64's `debug_vice.js`.
- Write the KickAss `.dbg` parser and the LSP parser fresh, with golden tests from `research/samples`.
- Keep `kickass_ls` as an optional future engine.

## Consequences

- The ~2k lines of debugger code that vs64 already has must be written and tested by us.
- No upstream to track; we own every bug.
- Possible later upstream contribution: RD support for vs64 (their issue #79) using our `RetroDebuggerBackend` learnings.
