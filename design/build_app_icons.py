# Builds the home-screen icons from public/art/app-icon.png, full bleed: the green fills the whole square (the phone
# rounds the corners itself) and the white "b" is redrawn smaller, so it sits like the logo does at full size.
# public/icon-192.png and icon-512.png (manifest) and apple-touch-icon.png (iPhone, 180 px).
# Run from the repo root: python3 design/build_app_icons.py
import numpy as np
from PIL import Image, ImageFilter

SRC = 'public/art/app-icon.png'
INSET = 0.075  # past the logo's rounded, see-through corners
B_SCALE = 0.80  # the "b" relative to how big it is in the cropped logo


def layers():
    """The logo's green background (with the "b" filled in) and the "b" on its own."""
    logo = Image.open(SRC).convert('RGBA')
    logo = logo.crop(logo.getbbox())
    w, h = logo.size
    side = min(w, h)
    left, top = (w - side) // 2, (h - side) // 2
    cut = round(side * INSET)
    square = logo.crop((left + cut, top + cut, left + side - cut, top + side - cut)).convert('RGB')

    rgb = np.asarray(square, dtype=np.float64)
    # Where the "b" (and its soft shadow) is: bright, nearly colourless pixels, widened generously.
    rough = rgb.min(axis=2) > 150
    hole = Image.fromarray((rough * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(61))
    keep = 1 - np.asarray(hole, dtype=np.float64)[..., None] / 255

    # Fill it from the surrounding green: a normalised blur, wide then finer, feathered into what's kept.
    filled = rgb.copy()
    for radius in (80, 40, 20):
        mask = Image.fromarray((keep[..., 0] * 255).astype(np.uint8))
        weight = np.asarray(mask.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float64)[..., None] / 255
        blurred = np.stack([np.asarray(Image.fromarray((filled[..., c] * keep[..., 0]).clip(0, 255).astype(np.uint8))
                                       .filter(ImageFilter.GaussianBlur(radius)), dtype=np.float64) for c in range(3)], axis=2)
        trust = np.clip((weight - 0.05) / 0.25, 0, 1) if radius != 80 else 1  # fine passes only where they see green
        estimate = blurred / np.maximum(weight, 1e-3)
        filled = rgb * keep + (estimate * trust + filled * (1 - trust)) * (1 - keep)
    soft = np.clip(np.asarray(hole.filter(ImageFilter.GaussianBlur(14)), dtype=np.float64)[..., None] / 255 * 2, 0, 1)
    smooth = np.asarray(Image.fromarray(filled.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)), dtype=np.float64)
    background_rgb = rgb * (1 - soft) + smooth * soft
    background = Image.fromarray(background_rgb.clip(0, 255).astype(np.uint8))

    # The "b" as white over that background: how far each pixel is from the green toward white.
    alpha = ((rgb - smooth) / np.maximum(255 - smooth, 1)).min(axis=2)
    alpha = np.clip((alpha - 0.15) / 0.75, 0, 1)  # drop the faint shadow, keep the solid letter and its smooth edge
    b = Image.new('RGBA', square.size, (255, 255, 255, 0))
    b.putalpha(Image.fromarray((alpha * 255).astype(np.uint8)))
    return background, b


def app_icon(size):
    background, b = layers()
    n = background.width
    box = b.getbbox()
    glyph = b.crop(box)
    gw, gh = round(glyph.width * B_SCALE), round(glyph.height * B_SCALE)
    glyph = glyph.resize((gw, gh), Image.LANCZOS)
    # Keep the b's centre where it was.
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    tile = background.convert('RGBA')
    tile.alpha_composite(glyph, (round(cx - gw / 2), round(cy - gh / 2)))
    return tile.resize((size, size), Image.LANCZOS).convert('RGB')


if __name__ == '__main__':
    for size, name in ((192, 'icon-192.png'), (512, 'icon-512.png'), (180, 'apple-touch-icon.png')):
        app_icon(size).save(f'public/{name}', optimize=True)
    print('written')
