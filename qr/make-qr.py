#!/usr/bin/env python3
"""QR المنيو — نفس تنسيق البوستر المرجعي بألوان الهوية (كحلي/برتقالي).

كل القياسات نِسَب من عرض الصفحة، فبتطلع متطابقة على كل المقاسات.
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

URL = 'https://is.gd/4PSbHF'

NAVY = HexColor('#16386B')
ORANGE = HexColor('#F58220')
CREAM = HexColor('#FBF9F5')
WHITE = HexColor('#FFFFFF')

pdfmetrics.registerFont(TTFont('ArB', str(FONTS / 'NotoNaskhArabic-Bold.ttf')))
pdfmetrics.registerFont(TTFont('Lat', str(FONTS / 'Poppins-SemiBold.ttf')))


def ar(text):
    return get_display(arabic_reshaper.reshape(text))


def qr_png(path, px):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, box_size=20, border=4)
    qr.add_data(URL)
    qr.make(fit=True)
    img = qr.make_image(fill_color=(22, 56, 107), back_color=(255, 255, 255)).convert('RGB')
    img.resize((px, px), Image.LANCZOS).save(path, optimize=True)


def diamond(c, cx, cy, r, color):
    p = c.beginPath()
    p.moveTo(cx, cy + r)
    p.lineTo(cx + r, cy)
    p.lineTo(cx, cy - r)
    p.lineTo(cx - r, cy)
    p.close()
    c.setFillColor(color)
    c.drawPath(p, stroke=0, fill=1)


def sheet(path, w_mm, h_mm, bleed_mm=0):
    w, h = w_mm * mm, h_mm * mm
    b = bleed_mm * mm
    W = w  # مرجع النِّسَب

    def f(v):
        return v * W

    c = canvas.Canvas(str(path), pagesize=(w + b * 2, h + b * 2))
    c.setTitle('مأكولات أطيب فادي — QR')
    c.translate(b, b)

    c.setFillColor(CREAM)
    c.rect(-b, -b, w + b * 2, h + b * 2, stroke=0, fill=1)

    # إطار مزدوج بزوايا مدوّرة
    c.setStrokeColor(NAVY)
    c.setLineWidth(1.2)
    o = f(.019)
    c.roundRect(o, o, w - o * 2, h - o * 2, f(.026), stroke=1, fill=0)
    c.setLineWidth(.6)
    i = f(.040)
    c.roundRect(i, i, w - i * 2, h - i * 2, f(.020), stroke=1, fill=0)

    cx = w / 2

    # توسيط عمودي للكتلة كاملة (ارتفاعها ≈ 1.248 من العرض)
    logo = f(.155)
    y = h - max((h - 1.248 * W) / 2, f(.030))
    c.drawImage(ImageReader(str(LOGO)), cx - logo / 2, y - logo, logo, logo, mask='auto')

    # العنوان
    y -= logo + f(.050)
    c.setFillColor(NAVY)
    c.setFont('ArB', f(.062))
    c.drawCentredString(cx, y, ar('مأكولات أطيب فادي'))

    # سطر إنجليزي
    y -= f(.040)
    c.setFillColor(ORANGE)
    c.setFont('Lat', f(.026))
    c.drawCentredString(cx, y, 'F A D I   B E S T   ·   M E N U')

    # فاصل + معيّن
    y -= f(.038)
    c.setStrokeColor(NAVY)
    c.setLineWidth(.6)
    c.line(cx - f(.200), y, cx - f(.038), y)
    c.line(cx + f(.038), y, cx + f(.200), y)
    diamond(c, cx, y, f(.011), ORANGE)

    # صندوق الـQR
    box = f(.690)
    box_top = y - f(.030)
    bx, by = cx - box / 2, box_top - box
    c.setFillColor(WHITE)
    c.setStrokeColor(NAVY)
    c.setLineWidth(.9)
    c.roundRect(bx, by, box, box, f(.022), stroke=1, fill=1)

    inner = box - f(.085)
    c.drawImage(ImageReader(str(OUT / 'qr.png')), cx - inner / 2, by + f(.0425), inner, inner)

    # الجملة السفلية
    c.setFillColor(NAVY)
    c.setFont('ArB', f(.040))
    c.drawCentredString(cx, by - f(.058), ar('امسح الكود واستعرض المنيو'))

    c.showPage()
    c.save()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    qr_png(OUT / 'qr.png', 1400)
    qr_png(ROOT / 'qr' / 'qr-menu.png', 1200)

    for name, w, h in (('fadi-qr-a6', 105, 148), ('fadi-qr-a5', 148, 210)):
        sheet(OUT / f'{name}.pdf', w, h)
        sheet(OUT / f'{name}-bleed3.pdf', w, h, bleed_mm=3)
        doc = pymupdf.open(OUT / f'{name}.pdf')
        doc[0].get_pixmap(dpi=300).save(OUT / f'{name}.png')
        doc.close()
    print('ok ->', OUT)


if __name__ == '__main__':
    main()
