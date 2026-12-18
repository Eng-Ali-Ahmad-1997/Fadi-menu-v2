# AGENTS.md — مأكولات أطيب فادي (المنيو الرقمي)

## البنية
- موقع ثابت بدون بناء: `index.html` + `styles.css` + `app.js` + `menu-data.json`، ولوحة تحكم في `admin/`.
- `menu-data.json` هو المصدر الوحيد للمحتوى: `menu[section].items[]` (كل صنف: `key`, `name`, `name_en`, `desc`, `desc_en`, `price`, `offer`, `hidden`)، `images[itemKey]`, `settings` (فروع، واتساب، `section_images`, `admin.password_sha256`, `publish`).
- `key` الصنف هو مفتاح السلة (`localStorage`) والصور → **يجب أن يكون فريداً عبر كل الأقسام**.
- عند تغيير `styles.css` أو `app.js` ارفع نسخة الاستعلام `?v=N` في `index.html` و`admin/index.html` (وبادئة «النسخة» في اللوحة) وإلا الكاش بيضل يخدم القديم.

## تشغيل واختبار محلي
```bash
python3 -m http.server 12000        # ثم http://127.0.0.1:12000
chromium --headless=new --no-sandbox --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-prof about:blank
node /tmp/test-menu.mjs             # فحوص CDP (أقسام، صور، أسعار، بحث، سلة، واتساب)
```
- الصور تُحمّل بـ `loading=lazy` → لا تنتظر `onload` لكل الصور في الاختبارات (بيعلّق). افحص `img.complete && !img.naturalWidth` فقط.
- لا تمرّر مخرجات سكربتات CDP عبر `| tail` — الـ buffer بيخفي كل شي لحد الإنهاء.

## إضافة أصناف/أقسام
1. عدّل `menu-data.json` (سكربت بايثون + `json.dump(ensure_ascii=False, indent=2)` أسهل من التعديل اليدوي).
2. حط صورة 800×600 في `assets/items/` واربطها في `images[key]` — كل صنف لازم صورة، وإلا بتطلع بطاقة فاضية.
3. `settings.section_images[section]` لصورة شريحة القسم.

## الصور
- المصدر المستعمل: ويكيبيديا (REST summary / `pageimages`) وويكيميديا كومنز. **حدّ المعدل صارم** (HTTP 429) — نزّل بدفعات صغيرة مع `sleep 2.5s`.
- بعض صور كومنز فيها شعار/سطر حقوق بالزاوية → اقصص الحافة (`ImageOps.fit` بعد crop) قبل الاستعمال.
- الصور الحالية توضيحية؛ للاستخدام التجاري الطويل يفضّل تبديلها بصور المطعم الحقيقية بنفس اسم الملف.

## النشر
- GitHub Pages من `main` (الجذر). بعد الدمج انتظر `GET /repos/:o/:r/pages/builds/latest` → `built`.
- أداة `create_pr` ترجع 403 → أنشئ الـ PR عبر REST API بـ `GITHUB_TOKEN`/`GH_PUSH_TOKEN`، والدمج عبر `PUT /pulls/:n/merge-async` (squash) ثم تابع الـ status.
