# مأكولات أطيب فادي — المنيو الرقمي

منيو إلكتروني ثابت (HTML/CSS/JS) بدون أي بناء أو اعتماديات، جاهز للنشر على GitHub Pages.

## الصفحات
- `index.html` — واجهة المنيو (هيدر، بانر، بحث، شرائح أقسام، كروت الأصناف، سلة، إرسال طلب واتساب).
- `styles.css` — كل التنسيقات. الألوان مشتقّة من متغيّر واحد `--accent`.
- `app.js` — تحميل البيانات، البحث، السلة (تُحفظ في `localStorage`)، ونموذج الطلب.
- `menu-data.json` — كل المحتوى: الأقسام، الأصناف، الأسعار، الصور، بيانات المطعم.

## تعديل المحتوى
كل شي من `menu-data.json`:

```json
{
  "menu": { "offers": { "label": "عروض مميزة", "items": [ { "key": "offer-family-shawma", "name": "وجبة عائلية شاورما", "desc": "...", "price": 250000, "offer": true } ] } },
  "images": { "offer-family-shawma": "assets/items/r1-13.jpg" },
  "settings": {
    "restaurant": { "name_ar": "مأكولات أطيب فادي" },
    "contact": { "phone": "0964405088", "whatsapp": "0964405087" },
    "section_images": { "offers": "img/cats/offers.jpg" },
    "branches": [ { "name_ar": "فرع كفر بطنا", "phones": ["0964405085"] } ]
  }
}
```

- لإخفاء صنف: `"hidden": true`.
- لإضافة صنف: ضيفه داخل `items` لنفس القسم، وضيف صورته في `images` بنفس `key`.
- رقم واتساب الطلبات يُقرأ من `settings.contact.whatsapp` (وإذا فاضي من `phone`).

## تشغيل محلي
```bash
python3 -m http.server 8000
# ثم افتح http://localhost:8000
```

## النشر
GitHub Pages من فرع `main` (المجلد الجذر) — الموقع:
`https://tomasloper266-svg.github.io/Fadi-menu-v2/`

## الملفات
- `assets/items/` — صور الأصناف (93 صورة).
- `img/cats/` — صور الأقسام (19 صورة).
- `img/logo-*.png` / `logo.svg` — الشعار.
