#!/usr/bin/env python3
"""توليد QR المنيو (طباعة + شاشة) — إطار مزدوج، حكي قليل.

Usage: python3 qr/make-qr.py
"""
from pathlib import Path

import arabic_reshaper
import pymupdf
import qrcode
from bidi.algorithm import get_display
from PIL import Image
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

# رابط قصير: تطبيقات أندرويد ما بتعتبر نطاق .tech رابطًا
URL = 'https://is.gd/4PSbHF'

NAVY = HexColor('#16386B')
ORANGE = HexColor('#F58220')
CREAM = HexColor('#FBF9F5')
WHITE = HexColor('#FFFFFF')

pdfmetrics.registerFont(TTFont('ArB', str(FONTS / 'NotoNaskhArabic-Bold.ttf')))
pdfmetrics.registerFont(TTFont('Lat', str(FONTS / 'Poppins-SemiBold.ttf')))

# قياسات المليمتر لكل قالب: خطوط، شعار، هوامش
TPL = {
    'portrait': dict(ref=148, inset=8, logo=30, top=14, gap_logo=10, title=24, gap_title=9,
                     sub=10, gap_sub=7, foot=13, foot_y=18, gap_qr=8, side_pad=12),
    'square': dict(ref=100, inset=6, logo=16, top=6, gap_logo=0, title=0, gap_title=0,
                   sub=0, gap_sub=0, foot=10, foot_y=8, gap_qr=5, side_pad=10),
}


def ar(text):
    return get_display(arabic_reshaper.reshape(text))


def qr_png(path, px):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, box_size=20, border=4)
    qr.add_data(URL)
    qr.make(fit=True)
    img = qr.make_image(fill_color=(22, 56, 107), back_color=(255, 255, 255)).convert('RGB')
    img.resize((px, px), Image.LANCZOS).save(path, optimize=True)


def sheet(path, w_mm, h_mm, template, bleed_mm=0):
    t = TPL[template]
    k = min(w_mm, h_mm) / t['ref']  # كل المقاسات تتناسب مع مقاس الورقة

    def d(v):
        return v * k * mm

    w, h = w_mm * mm, h_mm * mm
    b = bleed_mm * mm
    c = canvas.Canvas(str(path), pagesize=(w + b * 2, h + b * 2))
    c.setTitle('مأكولات أطيب فادي — QR')
    c.translate(b, b)

    c.setFillColor(CREAM)
    c.rect(-b, -b, w + b * 2, h + b * 2, stroke=0, fill=1)

    i = d(t['inset'])
    c.setStrokeColor(NAVY)
    c.setLineWidth(1.1)
    c.rect(i, i, w - i * 2, h - i * 2, stroke=1, fill=0)
    c.setStrokeColor(ORANGE)
    c.setLineWidth(.5)
    j = i + d(2.2)
    c.rect(j, j, w - j * 2, h - j * 2, stroke=1, fill=0)

    cx = w / 2
    y = h - d(t['top'])
    logo = d(t['logo'])
    c.drawImage(ImageReader(str(LOGO)), cx - logo / 2, y - logo, logo, logo, mask='auto')

    y -= logo + d(t['gap_logo'])
    if t['title']:
        c.setFillColor(NAVY)
        c.setFont('ArB', t['title'] * k)
        c.drawCentredString(cx, y, ar('مأكولات أطيب فادي'))
        y -= d(5)

    if t['sub']:
        y -= d(t['gap_title'])
        c.setFillColor(ORANGE)
        c.setFont('Lat', t['sub'] * k)
        c.drawCentredString(cx, y, 'F A D I   B E S T')

        y -= d(t['gap_sub'])
        c.setStrokeColor(ORANGE)
        c.setLineWidth(.6)
        c.line(cx - d(26), y, cx - d(4), y)
        c.line(cx + d(4), y, cx + d(26), y)
        c.setFillColor(ORANGE)
        c.circle(cx, y, d(1.4), stroke=0, fill=1)

    foot_y = i + d(t['foot_y'])
    c.setFillColor(NAVY)
    c.setFont('ArB', t['foot'] * k)
    c.drawCentredString(cx, foot_y, ar('امسح الكود واستعرض المنيو'))

    qr_bottom = foot_y + d(7)
    qr_top = y - d(t['gap_qr'])
    side = min(w - (i + d(t['side_pad'])) * 2, qr_top - qr_bottom)
    pad = d(4)
    c.setFillColor(WHITE)
    c.roundRect(cx - side / 2 - pad, qr_bottom - pad, side + pad * 2, side + pad * 2, d(3), stroke=0, fill=1)
    c.drawImage(ImageReader(str(OUT / 'qr.png')), cx - side / 2, qr_bottom, side, side)

    c.showPage()
    c.save()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    qr_png(OUT / 'qr.png', 1400)
    qr_png(ROOT / 'qr' / 'qr-menu.png', 1200)

    jobs = [
        ('fadi-qr-table-10x10', 100, 100, 'square'),
        ('fadi-qr-a6', 105, 148, 'portrait'),
        ('fadi-qr-a5', 148, 210, 'portrait'),
    ]
    for name, w, h, tpl in jobs:
        sheet(OUT / f'{name}.pdf', w, h, tpl)
        sheet(OUT / f'{name}-bleed3.pdf', w, h, tpl, bleed_mm=3)
        doc = pymupdf.open(OUT / f'{name}.pdf')
        doc[0].get_pixmap(dpi=300).save(OUT / f'{name}.png')
        doc.close()
    print('ok ->', OUT)


if __name__ == '__main__':
    main()
