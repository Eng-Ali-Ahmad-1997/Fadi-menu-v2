#!/usr/bin/env python3
"""Generate print-ready QR codes for the menu.

Usage: python3 qr/make-qr.py [URL]
Default URL is the live GitHub Pages address; pass the final domain once it is ready.
"""
import sys
from pathlib import Path

import qrcode
from qrcode.image.svg import SvgPathImage
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'qr'
URL = sys.argv[1] if len(sys.argv) > 1 else 'https://tomasloper266-svg.github.io/Fadi-menu-v2/'
DARK = (43, 26, 16)
LIGHT = (255, 253, 249)


def build(**kwargs):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_H, box_size=20, border=2, **kwargs)
    qr.add_data(URL)
    qr.make(fit=True)
    return qr


def main():
    OUT.mkdir(exist_ok=True)

    img = build().make_image(fill_color=DARK, back_color=LIGHT).convert('RGB')
    img = img.resize((2000, 2000), Image.NEAREST)

    logo = Image.open(ROOT / 'img' / 'logo-512.png').convert('RGBA')
    side = int(img.width * 0.21)
    logo = logo.resize((side, side), Image.LANCZOS)
    pad = int(side * 0.09)
    plate = Image.new('RGBA', (side + pad * 2, side + pad * 2), LIGHT + (255,))
    ImageDraw.Draw(plate).rounded_rectangle(
        (0, 0, plate.width - 1, plate.height - 1), radius=plate.width // 2, fill=LIGHT + (255,))
    plate.paste(logo, (pad, pad), logo)
    pos = ((img.width - plate.width) // 2, (img.height - plate.height) // 2)
    img = img.convert('RGBA')
    img.alpha_composite(plate, pos)
    img.convert('RGB').save(OUT / 'menu-qr.png', optimize=True)

    build(image_factory=SvgPathImage).make_image().save(OUT / 'menu-qr.svg')
    print(f'QR -> {URL}')
    print(f'  {OUT / "menu-qr.png"}  (2000x2000)')
    print(f'  {OUT / "menu-qr.svg"}  (vector)')


if __name__ == '__main__':
    main()
