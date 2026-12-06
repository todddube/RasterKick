/** The C64 view: the emulator's screen on a canvas, and the VIC-II state below it. */

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };
const vscode = acquireVsCodeApi();

interface Frame {
  /** RetroDebugger: a PNG instead of indexed pixels. */
  png?: string;
  width: number;
  height: number;
  pixels: string;
  palette: [number, number, number][];
  running: boolean;
}
interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Sprite {
  index: number;
  enabled: boolean;
  x: number;
  y: number;
  color: string;
  multicolor: boolean;
  expandX: boolean;
  expandY: boolean;
  behindBackground: boolean;
  dataAddress?: number;
}
interface Vic {
  mode: string;
  screenOn: boolean;
  rows: number;
  columns: number;
  scrollX: number;
  scrollY: number;
  bank: number;
  bankBase: number;
  screenAddress: number;
  charsetAddress?: number;
  charsetIsRom?: boolean;
  bitmapAddress?: number;
  border: string;
  background: string[];
  rasterIrqLine: number;
  irqEnabled: string[];
  sprites: Sprite[];
}

const SWATCH: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#813338',
  cyan: '#75CEC8',
  purple: '#8E3C97',
  green: '#56AC4D',
  blue: '#2E2C9B',
  yellow: '#EDF171',
  orange: '#8E5029',
  brown: '#553800',
  'light red': '#C46C71',
  'dark grey': '#4A4A4A',
  grey: '#7B7B7B',
  'light green': '#A9FF9F',
  'light blue': '#706DEB',
  'light grey': '#B2B2B2',
};

const app = document.getElementById('app')!;
let full = false;
let live = false;
let last: { screen: Frame; crop?: Crop; vic: Vic } | undefined;

const hex = (n: number): string => `$${n.toString(16).toUpperCase().padStart(4, '0')}`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const swatch = (name: string): string =>
  `<span class="sw" style="background:${SWATCH[name] ?? '#000'}" title="${esc(name)}"></span>${esc(name)}`;

function shell(status: string): void {
  app.innerHTML = `
    <div class="bar">
      <button data-a="capture" title="Grab the screen now (also while the program runs)">⟳ Capture</button>
      <label><input type="checkbox" data-a="live" ${live ? 'checked' : ''}> Live</label>
      <label><input type="checkbox" data-a="full" ${full ? 'checked' : ''}> Full frame</label>
      <button data-a="save" title="Save as PNG (2×)">Save PNG</button>
      <span class="status">${esc(status)}</span>
    </div>
    <canvas id="screen" role="img" aria-label="C64 screen"></canvas>
    <div id="vic"></div>`;
}

function draw(): void {
  if (!last) return;
  const { screen, vic } = last;
  const canvas = document.getElementById('screen') as HTMLCanvasElement | null;
  if (!canvas) return;
  if (screen.png) {
    const image = new Image();
    image.onload = () => {
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
    };
    image.src = `data:image/png;base64,${screen.png}`;
    renderVic(vic);
    return;
  }
  const crop = full ? { x: 0, y: 0, width: screen.width, height: screen.height } : last.crop!;
  canvas.width = crop.width;
  canvas.height = crop.height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(crop.width, crop.height);
  const px = Uint8Array.from(atob(screen.pixels), (c) => c.charCodeAt(0));
  for (let y = 0; y < crop.height; y++) {
    for (let x = 0; x < crop.width; x++) {
      const c = screen.palette[px[(crop.y + y) * screen.width + crop.x + x] ?? 0] ?? [0, 0, 0];
      const o = (y * crop.width + x) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  renderVic(vic);
}

function renderVic(vic: Vic): void {
  const sprites = vic.sprites.filter((s) => s.enabled);
  document.getElementById('vic')!.innerHTML = `
    <h3>VIC-II</h3>
    <table class="kv">
      <tr><th>Mode</th><td>${esc(vic.mode)}${vic.screenOn ? '' : ' (screen off)'}</td></tr>
      <tr><th>Bank</th><td>${vic.bank}: ${hex(vic.bankBase)}–${hex(vic.bankBase + 0x3fff)}</td></tr>
      <tr><th>Screen</th><td>${hex(vic.screenAddress)}</td></tr>
      ${vic.bitmapAddress !== undefined ? `<tr><th>Bitmap</th><td>${hex(vic.bitmapAddress)}</td></tr>` : ''}
      ${vic.charsetAddress !== undefined ? `<tr><th>Charset</th><td>${hex(vic.charsetAddress)}${vic.charsetIsRom ? ' (character ROM)' : ''}</td></tr>` : ''}
      <tr><th>Size</th><td>${vic.columns} × ${vic.rows}, scroll x ${vic.scrollX} y ${vic.scrollY}</td></tr>
      <tr><th>Border</th><td>${swatch(vic.border)}</td></tr>
      <tr><th>Background</th><td>${swatch(vic.background[0] ?? 'black')}</td></tr>
      <tr><th>Raster IRQ</th><td>line ${vic.rasterIrqLine} ($${vic.rasterIrqLine.toString(16)})${vic.irqEnabled.length ? `, enabled: ${esc(vic.irqEnabled.join(', '))}` : ', no VIC-II IRQs enabled'}</td></tr>
    </table>
    <h3>Sprites ${sprites.length ? `(${sprites.length} on)` : '(none on)'}</h3>
    ${
      sprites.length
        ? `<table class="grid"><tr><th>#</th><th>X</th><th>Y</th><th>Colour</th><th>Data</th><th></th></tr>${sprites
            .map(
              (s) =>
                `<tr><td>${s.index}</td><td>${s.x}</td><td>${s.y}</td><td>${swatch(s.color)}</td><td>${s.dataAddress !== undefined ? hex(s.dataAddress) : ''}</td><td>${[s.multicolor ? 'MC' : '', s.expandX ? '2×W' : '', s.expandY ? '2×H' : '', s.behindBackground ? 'behind' : ''].filter(Boolean).join(' ')}</td></tr>`,
            )
            .join('')}</table>`
        : ''
    }`;
}

app.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
  if (!a || a.tagName === 'INPUT') return;
  if (a.dataset.a === 'capture') vscode.postMessage({ type: 'capture' });
  if (a.dataset.a === 'save') vscode.postMessage({ type: 'save', full });
});
app.addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  if (input.dataset.a === 'live') {
    live = input.checked;
    vscode.postMessage({ type: 'live', on: live });
  } else if (input.dataset.a === 'full') {
    full = input.checked;
    draw();
  }
});

window.addEventListener('message', (ev: MessageEvent) => {
  const m = ev.data as { type: string; screen?: Frame; crop?: Crop; vic?: Vic; message?: string };
  if (m.type === 'frame' && m.screen && m.vic) {
    last = { screen: m.screen, ...(m.crop ? { crop: m.crop } : {}), vic: m.vic };
    shell(m.screen.running ? 'running (captured)' : 'stopped');
    draw();
  } else if (m.type === 'running') {
    const status = app.querySelector('.status');
    if (status) status.textContent = 'running: Capture or Live to look';
    else shell('running: Capture or Live to look');
  } else if (m.type === 'idle') {
    live = false;
    last = undefined;
    app.innerHTML =
      '<p class="hint">Start debugging (F5) to see the C64 screen and the VIC-II state here.</p>';
  } else if (m.type === 'error') {
    shell(`could not read the screen: ${m.message ?? ''}`);
    draw();
  }
});

app.innerHTML = '<p class="hint">Start debugging (F5) to see the C64 screen and the VIC-II state here.</p>';
vscode.postMessage({ type: 'ready' });

export {};
