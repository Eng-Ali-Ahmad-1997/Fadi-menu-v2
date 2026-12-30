#!/usr/bin/env python3
"""توليد أكواد QR للمنيو (نسخة رقمية + فيكتور).

Usage: python3 qr/make-qr.py [URL]
"""
import sys
from pathlib import Path

import qrcode
from qrcode.image.svg import SvgPathImage
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'qr'
URL = sys.argv[1] if len(sys.argv) > 1 else 'https://fadi-menu.aliengineer.tech/'
DARK = (22, 56, 107)
LIGHT = (255, 253, 249)

# هامش هادئ 4 وحدات = المواصفة القياسية، بيخلي التطبيقات تلتقط الكود أسرع
QUIET = 4


def build(level=qrcode.constants.ERROR_CORRECT_Q, **kwargs):
    qr = qrcode.QRCode(error_correction=level, box_size=20, border=QUIET, **kwargs)
    qr.add_data(URL)
    qr.make(fit=True)
    return qr


def flat(level=qrcode.constants.ERROR_CORRECT_Q, px=1200):
    img = build(level).make_image(fill_color=DARK, back_color=LIGHT).convert('RGB')
    return img.resize((px, px), Image.LANCZOS)


def with_logo(img, ratio=0.16):
    logo = Image.open(ROOT / 'img' / 'logo-512.png').convert('RGBA')
    side = int(img.width * ratio)
    logo = logo.resize((side, side), Image.LANCZOS)
    pad = int(side * 0.12)
    plate = Image.new('RGBA', (side + pad * 2, side + pad * 2), LIGHT + (255,))
    ImageDraw.Draw(plate).rounded_rectangle(
        (0, 0, plate.width - 1, plate.height - 1), radius=plate.width // 2, fill=LIGHT + (255,))
    plate.paste(logo, (pad, pad), logo)
    out = img.convert('RGBA')
    out.alpha_composite(plate, ((img.width - plate.width) // 2, (img.height - plate.height) // 2))
    return out.convert('RGB')


def main():
    OUT.mkdir(exist_ok=True)

    with_logo(flat()).save(OUT / 'menu-qr.png', optimize=True)
    flat(qrcode.constants.ERROR_CORRECT_M).save(OUT / 'menu-qr-clean.png', optimize=True)
    build(image_factory=SvgPathImage).make_image().save(OUT / 'menu-qr.svg')

    print(f'QR -> {URL}')
    for name in ('menu-qr.png', 'menu-qr-clean.png', 'menu-qr.svg'):
        print(f'  {OUT / name}')


if __name__ == '__main__':
    main()
