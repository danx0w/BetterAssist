# Builds public/favicon-*.png and favicon.ico from public/art/app-icon.png.
# Run from the repo root: python3 design/build_favicons.py write

import sys
from PIL import Image, ImageFilter, ImageEnhance
SRC = 'public/art/app-icon.png'

def soft_icon(size, color=0.72, bright=1.06, bold=True):
    """The real logo, tuned to read like the top-bar logo at tab size."""
    src = Image.open(SRC).convert('RGBA')
    n = size * 8
    big = src.resize((n, n), Image.LANCZOS)
    a = big.getchannel('A')
    rgb = big.convert('RGB')
    # the white "b": bright, colourless pixels
    mask = rgb.convert('L').point(lambda v: 255 if v > 215 else 0)
    rgb = ImageEnhance.Color(rgb).enhance(color)
    rgb = ImageEnhance.Brightness(rgb).enhance(bright)
    if bold and size <= 48:
        mask = mask.filter(ImageFilter.MaxFilter(max(3, (n // 64) | 1)))
    rgb.paste((255, 255, 255), mask=mask)
    return Image.merge('RGBA', (*rgb.split(), a)).resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'preview':  # python3 design/build_favicons.py preview <dir with images/11.png>
        sp = sys.argv[2]
        t = Image.open(sp + '/images/11.png').convert('RGBA').crop((11, 12, 71, 74))
        src = Image.open(SRC).convert('RGBA')
        items = [t.resize((22, 22), Image.LANCZOS), src.resize((22, 22), Image.LANCZOS), soft_icon(22), soft_icon(32)]
        sheet = Image.new('RGB', (4 * 156 + 20, 176), (17, 28, 23))
        for i, im in enumerate(items):
            z = im.resize((136, 136), Image.NEAREST)
            sheet.paste(z, (20 + i * 156, 20), z)
        sheet.save(sp + '/scratchpad/tuned2.png')
    else:
        for s in (16, 32, 48, 64, 192):
            soft_icon(s).save(f'public/favicon-{s}.png', optimize=True)
        ico = [soft_icon(s) for s in (16, 32, 48, 64)]
        ico[-1].save('public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)], append_images=ico[:-1])
        print('written')
