/**
 * The Setup panel's C64 boot-screen banner: copper bars bouncing behind a pixel logo with a
 * row-by-row colour gradient, and READY. with a blinking cursor. Drawn on a canvas in the C64
 * palette with RasterKick's own pixel font (not the Commodore logo or character set).
 * Static when the user prefers reduced motion, and paused while the panel is hidden.
 */
import font from './pixelfont.json';

const C64: Record<string, string> = {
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
  lightred: '#C46C71',
  darkgrey: '#4A4A4A',
  grey: '#7B7B7B',
  lightgreen: '#A9FF9F',
  lightblue: '#706DEB',
  lightgrey: '#B2B2B2',
};

const BARS: string[][] = [
  ['brown', 'orange', 'lightred', 'yellow', 'white', 'yellow', 'lightred', 'orange', 'brown'],
  ['blue', 'purple', 'lightblue', 'cyan', 'white', 'cyan', 'lightblue', 'purple', 'blue'],
  ['darkgrey', 'green', 'lightgreen', 'white', 'lightgreen', 'green', 'darkgrey'],
];
const LOGO_RAMP = [
  'white',
  'white',
  'cyan',
  'cyan',
  'cyan',
  'lightblue',
  'lightblue',
  'yellow',
  'yellow',
  'yellow',
  'orange',
  'orange',
  'lightred',
  'lightred',
];

const glyphs = (font as { glyphs: Record<string, string[]> }).glyphs;
const GW = 5;
const GH = 7;

function textWidth(text: string, scale: number): number {
  return text.length * (GW + 1) * scale - scale;
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x0: number,
  y0: number,
  scale: number,
  colour: (row: number) => string,
): void {
  let x = x0;
  for (const ch of text.toUpperCase()) {
    const g = glyphs[ch] ?? glyphs['?']!;
    for (let gy = 0; gy < GH; gy++) {
      for (let gx = 0; gx < GW; gx++) {
        if (g[gy]![gx] !== '#') continue;
        for (let sy = 0; sy < scale; sy++) {
          ctx.fillStyle = colour(gy * scale + sy);
          ctx.fillRect(x + gx * scale, y0 + gy * scale + sy, scale, 1);
        }
      }
    }
    x += (GW + 1) * scale;
  }
}

export function mountBanner(canvas: HTMLCanvasElement, subtitle: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ROWS = 40;
  let cols = 0;

  const layout = (): void => {
    const css = canvas.clientWidth || 600;
    const px = css >= 720 ? 4 : 3;
    cols = Math.max(80, Math.floor(css / px));
    canvas.width = cols;
    canvas.height = ROWS;
    canvas.style.height = `${ROWS * px}px`;
  };

  const frame = (t: number): void => {
    const W = cols;
    // The C64 screen: light-blue border, blue screen.
    ctx.fillStyle = C64.lightblue!;
    ctx.fillRect(0, 0, W, ROWS);
    ctx.fillStyle = C64.blue!;
    ctx.fillRect(2, 2, W - 4, ROWS - 4);
    // Copper bars bouncing on sines with different phases, behind the logo.
    const motion = still.matches ? 0 : 1;
    BARS.forEach((ramp, i) => {
      const centre = 19 + Math.sin(t / 900 + i * 2.1) * 12 * motion + (motion ? 0 : (i - 1) * 11);
      const top = Math.round(centre - ramp.length / 2);
      ramp.forEach((c, k) => {
        const y = top + k;
        if (y < 2 || y >= ROWS - 2) return;
        ctx.fillStyle = C64[c]!;
        ctx.fillRect(2, y, W - 4, 1);
      });
    });
    // Logo: as large as fits (3x / 2x / 1x), outlined in black so it reads over the bars.
    const scale = [3, 2, 1].find((sc) => textWidth('RASTERKICK', sc) + 8 <= W) ?? 1;
    const lw = textWidth('RASTERKICK', scale);
    const lx = Math.floor((W - lw) / 2);
    const ly = Math.max(4, Math.floor((ROWS - 13 - GH * scale) / 2) + 2);
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [1, 1],
      [2, 2],
    ] as const) {
      drawText(ctx, 'RASTERKICK', lx + dx, ly + dy, scale, () => C64.black!);
    }
    drawText(
      ctx,
      'RASTERKICK',
      lx,
      ly,
      scale,
      (row) => C64[LOGO_RAMP[Math.floor((row * LOGO_RAMP.length) / (GH * scale))]!]!,
    );
    // Subtitle and READY. with the blinking cursor.
    const sy = ROWS - 10;
    // A clean blue strip for the text line, like the screen below a raster split.
    ctx.fillStyle = C64.blue!;
    ctx.fillRect(2, sy - 2, W - 4, GH + 3);
    const sub = subtitle.toUpperCase();
    const sw = textWidth(sub, 1);
    const rw = textWidth('READY.', 1);
    const blink = still.matches || Math.floor(t / 530) % 2 === 0;
    const centred = Math.floor((W - sw) / 2);
    // Room for READY. + cursor on the left and the subtitle centred? Else the cursor follows it.
    const roomy = 5 + rw + 10 < centred;
    const sx = roomy ? centred : 5;
    drawText(ctx, sub, sx + 1, sy + 1, 1, () => C64.black!);
    drawText(ctx, sub, sx, sy, 1, () => C64.lightgreen!);
    if (roomy) drawText(ctx, 'READY.', 5, sy, 1, () => C64.white!);
    if (blink) {
      ctx.fillStyle = C64.lightblue!;
      ctx.fillRect(roomy ? 5 + rw + 2 : sx + sw + 3, sy, 5, GH);
    }
  };

  let raf = 0;
  let last = 0;
  const loop = (t: number): void => {
    if (t - last >= 33) {
      last = t;
      frame(t);
    }
    raf = requestAnimationFrame(loop);
  };
  const start = (): void => {
    cancelAnimationFrame(raf);
    layout();
    if (still.matches || document.hidden) frame(0);
    else raf = requestAnimationFrame(loop);
  };
  new ResizeObserver(start).observe(canvas);
  still.addEventListener('change', start);
  document.addEventListener('visibilitychange', start);
  start();
}
