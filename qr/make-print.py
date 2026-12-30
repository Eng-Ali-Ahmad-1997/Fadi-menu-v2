#!/usr/bin/env python3
"""Print-ready QR sheets for the menu: table sticker, A5 stand, A4 poster.

Usage: python3 qr/make-print.py
Outputs: qr/print/*.pdf (print) and qr/print/*.png (preview).
"""
import sys
from pathlib import Path

import arabic_reshaper
import qrcode
from bidi.algorithm import get_display
from PIL import Image
from qrcode.image.styledpil import StyledPilImage
from qrcode.image.styles.colormasks import SolidFillColorMask
from qrcode.image.styles.moduledrawers.pil import RoundedModuleDrawer
from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'qr' / 'print'
FONTS = ROOT / 'qr' / 'fonts'
LOGO = ROOT / 'img' / 'logo-512.png'
URL = 'https://fadi-menu.aliengineer.tech/'
URL_TEXT = 'fadi-menu.aliengineer.tech'

NAVY = HexColor('#16386B')
ORANGE = HexColor('#F58220')
WHITE = HexColor('#FFFFFF')
MUTED = HexColor('#6B7C93')
SURF = HexColor('#F6F8FC')

pdfmetrics.registerFont(TTFont('Ar', str(FONTS / 'NotoNaskhArabic-Regular.ttf')))
pdfmetrics.registerFont(TTFont('ArB', str(FONTS / 'NotoNaskhArabic-Bold.ttf')))
pdfmetrics.registerFont(TTFont('ArSB', str(FONTS / 'NotoNaskhArabic-Bold.ttf')))
pdfmetrics.registerFont(TTFont('Latin', str(FONTS / 'Poppins-SemiBold.ttf')))


def ar(text):
    return get_display(arabic_reshaper.reshape(text))


def centered(c, text, y, font, size, color):
    c.setFont(font, size)
    c.setFillColor(color)
    c.drawCentredString(c._pagesize[0] / 2, y, text)


STYLES = {
    'sticker': dict(pad=5, logo=.155, title=.052, sub=0, cta=.048, url=.030,
                    bar=.070, top=.030, bottom=.026, gap=.016, rad=.075),
    'stand': dict(pad=9, logo=.135, title=.055, sub=.028, cta=.042, url=.024,
                  bar=.055, top=.030, bottom=.022, gap=.018, rad=.038),
    'poster': dict(pad=12, logo=.120, title=.050, sub=.024, cta=.036, url=.020,
                   bar=.045, top=.028, bottom=.020, gap=.016, rad=.030),
}


def fs(height_mm, fill=.72):
    return height_mm * 2.835 * fill


def qr_image(path, px=1200):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, box_size=20, border=4)
    qr.add_data(URL)
    qr.make(fit=True)
    img = qr.make_image(
        image_factory=StyledPilImage,
        module_drawer=RoundedModuleDrawer(radius_ratio=.6),
        color_mask=SolidFillColorMask(back_color=(255, 255, 255), front_color=(22, 56, 107)),
    ).convert('RGB')
    img = img.resize((px, px), Image.LANCZOS)
    logo = Image.open(LOGO).convert('RGBA')
    side = int(px * .15)
    logo = logo.resize((side, side), Image.LANCZOS)
    pad = int(side * .14)
    plate = Image.new('RGBA', (side + pad * 2, side + pad * 2), (255, 255, 255, 255))
    plate.paste(logo, (pad, pad), logo)
    img = img.convert('RGBA')
    img.alpha_composite(plate, ((px - plate.width) // 2, (px - plate.height) // 2))
    img.convert('RGB').save(path, quality=95)


def build(name, w_mm, h_mm, style, bleed_mm=0):
    S = STYLES[style]
    w, h = w_mm * mm, h_mm * mm
    b = bleed_mm * mm
    suffix = f'-bleed{bleed_mm}' if bleed_mm else ''
    c = canvas.Canvas(str(OUT / f'{name}{suffix}.pdf'), pagesize=(w + b * 2, h + b * 2))
    c.setTitle('مأكولات أطيب فادي — QR المنيو')

    if b:
        c.translate(b, b)  # أصل الإحداثيات = حد القص، والخلفية بتفيض 3مم
    c.setFillColor(NAVY)
    c.rect(-b, -b, w + b * 2, h + b * 2, stroke=0, fill=1)
    c.setFillColor(ORANGE)
    c.rect(0, h - 3 * mm, w, 3 * mm, stroke=0, fill=1)

    pad = S['pad'] * mm
    card_x, card_y = pad, pad
    card_w, card_h = w - pad * 2, h - pad * 2
    c.setFillColor(WHITE)
    c.roundRect(card_x, card_y, card_w, card_h, S['rad'] * card_h, stroke=0, fill=1)

    ch = card_h
    fixed = S['top'] + S['logo'] + S['title'] + S['sub'] + S['cta'] + S['url'] + S['bar'] + S['bottom'] + S['gap'] * 5
    qr_side = min((1 - fixed) * ch, card_w * .70)

    y = card_y + card_h - S['top'] * ch
    logo_size = S['logo'] * ch
    y -= logo_size
    c.drawImage(ImageReader(str(LOGO)), (w - logo_size) / 2, y, logo_size, logo_size, mask='auto')

    y -= S['gap'] * ch
    y -= S['title'] * ch
    centered(c, ar('مأكولات أطيب فادي'), y, 'ArB', fs(S['title'] * ch / mm), NAVY)

    if S['sub']:
        y -= S['gap'] * ch
        y -= S['sub'] * ch
        centered(c, ar('شاورما • بروستد • وجبات • حلويات'), y, 'Ar', fs(S['sub'] * ch / mm), MUTED)

    y -= S['gap'] * ch
    y -= S['cta'] * ch
    centered(c, ar('امسح الكود وشوف المنيو'), y, 'ArB', fs(S['cta'] * ch / mm), ORANGE)

    # المساحة المتاحة فعلًا للـQR بعد حجز الشريط السفلي والرابط
    y -= S['gap'] * ch
    qr_pad = .030 * ch
    bottom_block = (S['bottom'] + S['bar'] + S['url']) * ch + S['gap'] * 2 * ch
    avail = y - (card_y + bottom_block)
    qr_side = min(qr_side, avail - qr_pad * 2)
    box = qr_side + qr_pad * 2
    spare = (y - box) - (card_y + bottom_block)
    if spare > 0:
        y -= min(spare / 2, .04 * ch)

    box_y = y - box
    c.setFillColor(SURF)
    c.setStrokeColor(ORANGE)
    c.setLineWidth(.006 * ch)
    c.roundRect((w - box) / 2, box_y, box, box, .05 * ch, stroke=1, fill=1)
    c.drawImage(ImageReader(str(OUT / 'qr-code.png')), (w - qr_side) / 2, box_y + qr_pad, qr_side, qr_side)

    url_y = box_y - S['gap'] * ch - S['url'] * ch * .62
    c.setFont('Latin', fs(S['url'] * ch / mm))
    c.setFillColor(NAVY)
    c.drawCentredString(w / 2, url_y, URL_TEXT)

    bar_h = S['bar'] * ch
    bar_y = card_y + S['bottom'] * ch
    c.setFillColor(NAVY)
    c.roundRect(card_x + .05 * card_w, bar_y, card_w - .10 * card_w, bar_h, bar_h / 2, stroke=0, fill=1)
    centered(c, ar('يفتح مباشرة على الموبيل — بدون تطبيق'),
             bar_y + bar_h / 2 - fs(bar_h / mm, .42) * .34, 'ArSB', fs(bar_h / mm, .45), WHITE)

    c.showPage()
    c.save()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    qr_image(OUT / 'qr-code.png')
    sheets = [('table-10x10', 100, 100, 'sticker'), ('stand-a5', 148, 210, 'stand'), ('poster-a4', 210, 297, 'poster')]
    for name, w, h, style in sheets:
        build(name, w, h, style)
        build(name, w, h, style, bleed_mm=3)
    import pymupdf

    for name in ('table-10x10', 'stand-a5', 'poster-a4'):
        pdf = OUT / f'{name}.pdf'
        png = OUT / f'{name}.png'
        try:
            doc = pymupdf.open(pdf)
            doc[0].get_pixmap(dpi=200).save(png)
            doc.close()
        except Exception:
            pass
        print(' ', pdf)


if __name__ == '__main__':
    sys.exit(main())
