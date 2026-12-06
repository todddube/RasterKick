"""RasterKick artwork: the extension icon and the README banner, drawn as pixel art.

Original designs in the C64 palette (Colodore values): raster bars, a C64-screen frame and
RasterKick's own 5x7 pixel font (src/webview/pixelfont.json). Not the Commodore logo.

    python3 art/make_art.py        # from packages/extension; writes images/*.png
"""
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FONT = json.load(open(os.path.join(ROOT, 'src', 'webview', 'pixelfont.json')))

# The 16 C64 colours (Colodore by Pepto).
C64 = {
    'black': (0x00, 0x00, 0x00), 'white': (0xFF, 0xFF, 0xFF), 'red': (0x81, 0x33, 0x38),
    'cyan': (0x75, 0xCE, 0xC8), 'purple': (0x8E, 0x3C, 0x97), 'green': (0x56, 0xAC, 0x4D),
    'blue': (0x2E, 0x2C, 0x9B), 'yellow': (0xED, 0xF1, 0x71), 'orange': (0x8E, 0x50, 0x29),
    'brown': (0x55, 0x38, 0x00), 'lightred': (0xC4, 0x6C, 0x71), 'darkgrey': (0x4A, 0x4A, 0x4A),
    'grey': (0x7B, 0x7B, 0x7B), 'lightgreen': (0xA9, 0xFF, 0x9F), 'lightblue': (0x70, 0x6D, 0xEB),
    'lightgrey': (0xB2, 0xB2, 0xB2),
}



def text_pixels(text, scale=1):
    """(x, y) pixels of `text` in the 5x7 font, 1 column between letters."""
    pts = []
    x0 = 0
    for ch in text.upper():
        g = FONT['glyphs'].get(ch, FONT['glyphs']['?'])
        for y, row in enumerate(g):
            for x, c in enumerate(row):
                if c == '#':
                    for dy in range(scale):
                        for dx in range(scale):
                            pts.append((x0 + x * scale + dx, y * scale + dy))
        x0 += (FONT['width'] + 1) * scale
    return pts, x0 - scale


def put(img, x, y, colour):
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), C64[colour] + (255,))


# Letters get a copper gradient row by row: chrome on top, sunset below (14 rows at 2x).
LOGO_RAMP = ['white', 'white', 'cyan', 'cyan', 'cyan', 'lightblue', 'lightblue',
             'yellow', 'yellow', 'yellow', 'orange', 'orange', 'lightred', 'lightred']
WARM5 = ['brown', 'orange', 'yellow', 'orange', 'brown']
COOL5 = ['purple', 'lightblue', 'cyan', 'lightblue', 'purple']


def bar(img, top, ramp, x0, x1):
    for i, c in enumerate(ramp):
        for x in range(x0, x1):
            put(img, x, top + i, c)


def logo(img, text, ox, oy, scale=2, ramp=LOGO_RAMP):
    """Pixel text with a per-row copper gradient and a hard black drop shadow."""
    pts, _ = text_pixels(text, scale)
    for x, y in pts:
        put(img, ox + x + 1, oy + y + 1, 'black')
    for x, y in pts:
        put(img, ox + x, oy + y, ramp[min(y * len(ramp) // (7 * scale), len(ramp) - 1)])


def screen(img, border='lightblue', inner='blue', rounded=True):
    n_w, n_h = img.width, img.height
    for y in range(n_h):
        for x in range(n_w):
            corner = rounded and (
                (x in (0, n_w - 1) and y in (0, 1, n_h - 2, n_h - 1)) or (y in (0, n_h - 1) and x in (1, n_w - 2))
            )
            if corner:
                continue
            edge = x < 2 or y < 2 or x >= n_w - 2 or y >= n_h - 2
            put(img, x, y, border if edge else inner)


def icon(size_px=256):
    n = 32
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    screen(img)
    bar(img, 3, WARM5, 2, n - 2)
    _, w = text_pixels('RK', 2)
    logo(img, 'RK', (n - w) // 2, 9)
    bar(img, 24, COOL5, 2, n - 2)
    return img.resize((size_px, size_px), Image.NEAREST)


def banner(width=1280, height=320, px=5):
    """README banner (256 x 64 pixels at 5x): bars, the RASTERKICK logo, a tag line, READY."""
    w, h = width // px, height // px
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    screen(img, rounded=False)
    bar(img, 4, WARM5, 2, w - 2)
    _, tw = text_pixels('RASTERKICK', 3)
    logo(img, 'RASTERKICK', (w - tw) // 2, 12, scale=3)
    tag, gw = text_pixels('KICK ASSEMBLER - VICE - RETRODEBUGGER')
    ox = (w - gw) // 2
    for x, y in tag:
        put(img, ox + x + 1, 37 + y + 1, 'black')
    for x, y in tag:
        put(img, ox + x, 37 + y, 'lightgreen')
    bar(img, 47, COOL5, 2, w - 2)
    ready, rw = text_pixels('READY.')
    for x, y in ready:
        put(img, 6 + x, 54 + y, 'lightblue')
    for y in range(54, 61):
        for x in range(6 + rw + 2, 6 + rw + 7):
            put(img, x, y, 'lightblue')
    return img.resize((width, height), Image.NEAREST)


if __name__ == '__main__':
    out = os.path.join(ROOT, 'images')
    os.makedirs(out, exist_ok=True)
    icon(256).save(os.path.join(out, 'icon.png'))
    banner().save(os.path.join(out, 'banner.png'))
    print('wrote images/icon.png, images/banner.png')
