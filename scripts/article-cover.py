"""
Draws an article's 1200x630 cover (src/content/articles/<slug>/images/cover.png): the venue and
topic, the model's name, the paper's title, and its architecture figure, on white with the site's
accent bar. Every article uses this one layout.

  python scripts/article-cover.py <figure.png> <cover.png> "<KICKER>" "<Name>" "<Paper title>"

  python scripts/article-cover.py src/content/articles/srmnet/images/architecture.png \
    src/content/articles/srmnet/images/cover.png "EUSIPCO 2022 · REAL IMAGE DENOISING" \
    "SRMNet" "Selective Residual M-Net for Real Image Denoising"

Fonts are Windows' Segoe UI and Consolas (C:/Windows/Fonts).
"""
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
ACCENT = (10, 116, 194)
FONTS = 'C:/Windows/Fonts/'
# The figure goes in the box between the title and the footer line.
BOX = (64, 245, W - 64, 575)


def flat(path):
    """The figure on white (some are transparent PNGs)."""
    im = Image.open(path)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGB', im.size, 'white')
        bg.paste(im, mask=im.split()[3])
        return bg
    return im.convert('RGB')


def trim(im, pad=4):
    """Cut the white margin around the figure, so every cover's figure fills its box the same way."""
    grey = im.convert('L').point(lambda v: 255 if v < 245 else 0)
    box = grey.getbbox()
    if not box:
        return im
    l, t, r, b = box
    return im.crop((max(l - pad, 0), max(t - pad, 0), min(r + pad, im.width), min(b + pad, im.height)))


def main(figure, out, kicker, name, title):
    c = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(c)
    d.rectangle([0, 0, W, 8], fill=ACCENT)
    mono = ImageFont.truetype(FONTS + 'consola.ttf', 20)
    d.text((64, 46), kicker, font=mono, fill=ACCENT)
    d.text((60, 88), name, font=ImageFont.truetype(FONTS + 'segoeuib.ttf', 84), fill=(15, 23, 42))
    d.text((64, 182), title, font=ImageFont.truetype(FONTS + 'segoeui.ttf', 34), fill=(51, 65, 85))

    fig = trim(flat(figure))
    bw, bh = BOX[2] - BOX[0], BOX[3] - BOX[1]
    s = min(bw / fig.width, bh / fig.height)
    fig = fig.resize((round(fig.width * s), round(fig.height * s)), Image.LANCZOS)
    c.paste(fig, (BOX[0] + (bw - fig.width) // 2, BOX[1] + (bh - fig.height) // 2))

    d.text((64, 590), '52hzfan.com/articles', font=mono, fill=(71, 85, 105))
    c.save(out, optimize=True)


if __name__ == '__main__':
    if len(sys.argv) != 6:
        sys.exit(__doc__)
    main(*sys.argv[1:])
