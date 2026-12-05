# ADR-003: Name "RasterKick", own language id and settings prefix

- **Status:** Proposed (2026-12-05)

## Context

"C64Tools" is generic and already used by several GitHub repos and two Homebrew taps. Other candidates checked:

- **Taken:** "VICE Bridge", "BreadBin".
- **Soft collision:** "RetroForge".
- **Free:** "KickVice", "Kickstand64", "RasterKick", "BorderFlash", "VICEKick", "KickRaster".

Details are in [research/02](../../research/02-marketplace-survey.md#name-check).

The language id `kickassembler` is claimed by 5 extensions, and the `kickassembler.*` settings prefix by 2.

## Decision

- Product: **RasterKick** (raster = the VIC-II/timing focus; Kick = Kick Assembler). Extension id `<publisher>.rasterkick`, npm scope `@rasterkick/*`.
- Language id: `kickass`. Settings prefix: `rasterkick.*`. Debug type: `rasterkick`. Task type: `rasterkick`.
- Repo: `~/Github/RasterKick`, later `github.com/todddube/RasterKick`.

## Open

- Marketplace publisher id: reuse an existing one, or create `retrodub`?
- Re-check the name on the Marketplace, Open VSX, npm and GitHub immediately before the first publish.
