/** The Memory Map panel: a 64 KiB bar with the C64's areas behind the program's blocks. */

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };
const vscode = acquireVsCodeApi();

interface Block {
  segment: string;
  name: string;
  start: string;
  end: string;
  bytes: number;
  drive: boolean;
  file?: string;
  line?: number;
}
interface Report {
  blocks: Block[];
  overlaps: { a: string; b: string; from: string; to: string }[];
  areas: { block: string; area: string; note: string }[];
  free: { start: string; end: string; bytes: number }[];
  totalBytes: number;
}

/** The C64's fixed areas, drawn behind the blocks. */
const AREAS: [number, number, string, string][] = [
  [0x0000, 0x00ff, 'Zero page', 'zp'],
  [0x0100, 0x01ff, 'Stack', 'stack'],
  [0x0200, 0x03ff, 'KERNAL/BASIC work area', 'sys'],
  [0x0400, 0x07ff, 'Screen', 'screen'],
  [0xa000, 0xbfff, 'BASIC ROM', 'rom'],
  [0xd000, 0xdfff, 'I/O', 'io'],
  [0xe000, 0xffff, 'KERNAL ROM', 'rom'],
];
/** One colour per segment, from the C64 palette. */
const SEGMENT_COLOURS = [
  '#75cec8',
  '#edf171',
  '#a9ff9f',
  '#c46c71',
  '#706deb',
  '#8e5029',
  '#8e3c97',
  '#b2b2b2',
];

const app = document.getElementById('app')!;
const hex = (s: string): number => parseInt(s.replace('$', ''), 16);
const pct = (a: number): string => `${((a / 0x10000) * 100).toFixed(4)}%`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const kib = (n: number): string => (n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);

function render(main: string, r: Report): void {
  const c64 = r.blocks.filter((b) => !b.drive);
  const segments = [...new Set(c64.map((b) => b.segment))];
  const colour = (seg: string): string => SEGMENT_COLOURS[segments.indexOf(seg) % SEGMENT_COLOURS.length]!;
  const overlapped = new Set(r.overlaps.flatMap((o) => [o.a, o.b]));
  const freeTotal = r.free.reduce((n, f) => n + f.bytes, 0);
  app.innerHTML = `
    <header>
      <h1>${esc(main)}</h1>
      <span class="stats">${kib(r.totalBytes)} in ${c64.length} block${c64.length === 1 ? '' : 's'} · ${kib(freeTotal)} free in $0801–$9FFF / $C000–$CFFF</span>
      <button data-a="build">Build</button>
    </header>
    <div class="bar" role="img" aria-label="64 KiB memory map">
      ${AREAS.map(([s, e, name, cls]) => `<div class="area ${cls}" style="left:${pct(s)};width:${pct(e - s + 1)}" title="${esc(name)} $${s.toString(16).toUpperCase().padStart(4, '0')}–$${e.toString(16).toUpperCase().padStart(4, '0')}"></div>`).join('')}
      ${c64
        .map((b) => {
          const s = hex(b.start);
          const width = Math.max(hex(b.end) - s + 1, 96); // at least visible
          return `<div class="block ${overlapped.has(b.name) ? 'overlap' : ''}" data-i="${r.blocks.indexOf(b)}" style="left:${pct(s)};width:${pct(width)};background:${colour(b.segment)}" title="${esc(b.name)} ${b.start}–${b.end} (${b.bytes} bytes, ${esc(b.segment)})"></div>`;
        })
        .join('')}
    </div>
    <div class="scale">${['$0000', '$2000', '$4000', '$6000', '$8000', '$A000', '$C000', '$E000', '$FFFF'].map((l) => `<span>${l}</span>`).join('')}</div>
    <div class="legend">
      ${segments.map((s) => `<span><i style="background:${colour(s)}"></i>${esc(s)}</span>`).join('')}
      <span><i class="area rom"></i>ROM</span><span><i class="area io"></i>I/O</span><span><i class="area screen"></i>Screen</span><span><i class="area zp"></i>Zero page / stack</span>
    </div>
    ${
      r.overlaps.length
        ? `<div class="warn"><b>Overlaps</b><ul>${r.overlaps.map((o) => `<li>${esc(o.a)} and ${esc(o.b)} share ${o.from}–${o.to}</li>`).join('')}</ul></div>`
        : ''
    }
    ${
      r.areas.length
        ? `<div class="note"><b>Blocks in special areas</b><ul>${r.areas.map((a) => `<li>${esc(a.block)}: ${esc(a.area)} (${esc(a.note)})</li>`).join('')}</ul></div>`
        : ''
    }
    <h2>Blocks</h2>
    <table>
      <tr><th>Block</th><th>Segment</th><th>Start</th><th>End</th><th>Size</th></tr>
      ${r.blocks
        .map(
          (b, i) =>
            `<tr class="${b.file ? 'link' : ''} ${overlapped.has(b.name) ? 'overlap' : ''}" data-i="${i}"><td><i style="background:${b.drive ? '#4a4a4a' : colour(b.segment)}"></i>${esc(b.name)}${b.drive ? ' <span class="muted">(1541)</span>' : ''}</td><td>${esc(b.segment)}</td><td>${b.start}</td><td>${b.end}</td><td>${b.bytes}</td></tr>`,
        )
        .join('')}
    </table>
    <h2>Free RAM</h2>
    <table>
      <tr><th>Start</th><th>End</th><th>Size</th></tr>
      ${r.free.map((f) => `<tr><td>${f.start}</td><td>${f.end}</td><td>${kib(f.bytes)}</td></tr>`).join('')}
    </table>`;
  app.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
    el.addEventListener('click', () => {
      const b = r.blocks[Number(el.dataset.i)];
      if (b?.file) vscode.postMessage({ type: 'open', file: b.file, line: b.line });
    }),
  );
  app
    .querySelector('[data-a="build"]')
    ?.addEventListener('click', () => vscode.postMessage({ type: 'build' }));
}

window.addEventListener('message', (ev: MessageEvent) => {
  const m = ev.data as { type: string; main?: string; report?: Report; message?: string };
  if (m.type === 'map' && m.report) render(m.main ?? '', m.report);
  else if (m.type === 'empty') {
    app.innerHTML = `<p class="hint">No build of ${esc(m.main ?? 'this project')} with debug info yet.</p><button data-a="build">Build</button>`;
    app
      .querySelector('[data-a="build"]')
      ?.addEventListener('click', () => vscode.postMessage({ type: 'build' }));
  } else if (m.type === 'error')
    app.innerHTML = `<p class="hint">Could not read the debug info: ${esc(m.message ?? '')}</p>`;
});
vscode.postMessage({ type: 'ready' });

export {};
