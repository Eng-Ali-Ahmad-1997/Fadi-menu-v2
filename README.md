# مأكولات أطيب فادي — المنيو الرقمي

منيو إلكتروني (HTML/CSS/JS) + سيرفر Node بسيط يحفظ تعديلات لوحة التحكم **مباشرة على السيرفر**.
لا يحتاج بناء ولا اعتماديات خارجية.

## الصفحات
- `index.html` — واجهة المنيو (هيدر، بانر، بحث، شرائح أقسام، كروت الأصناف، سلة، إرسال طلب واتساب).
- `styles.css` — كل التنسيقات. الألوان مشتقّة من هوية الشعار: كحلي `--navy` + برتقالي `--orange`.
- `app.js` — تحميل البيانات، البحث، السلة (تُحفظ في `localStorage`)، ونموذج الطلب.
- `seed/menu-data.json` — نسخة «بذرة» تُستخدم فقط عند أول تشغيل للسيرفر (إذا ما في بيانات حيّة).
- `server.js` — السيرفر: يقدّم الملفات + واجهة حفظ/رفع صور/تغيير كلمة المرور.
- `admin/` — لوحة التحكم.
- `deploy/` — سكربت النشر الآمن + وحدات systemd + نسخ احتياطي يومي.

## أين تُحفظ البيانات؟
كل ما يُعدَّل من اللوحة (الأسعار، الصور، الفروع، كلمة المرور) يُحفظ في **مجلد البيانات** خارج الكود:

| المسار | الوصف |
| --- | --- |
| `$DATA_DIR/menu-data.json` | المحتوى الحيّ للمنيو |
| `$DATA_DIR/uploads/` | الصور المرفوعة من اللوحة (`uploads/bb-*.jpg`) |
| `$DATA_DIR/backups/` | نسخة احتياطية تلقائية قبل كل حفظ (آخر 30) |
| `$DATA_DIR/sessions.json` | جلسات الدخول (تبقى صالحة بعد إعادة تشغيل الخدمة) |

`DATA_DIR` افتراضيًا `./.data`، وعلى السيرفر `/var/lib/fadi-menu`.
لذلك أي `git pull` أو إعادة نشر للكود **لا يمسح** أي تعديل.

## التشغيل
```bash
PORT=3002 DATA_DIR=/var/lib/fadi-menu node server.js
```
- الموقع: `http://<host>:3002/`
- اللوحة: `http://<host>:3002/admin/`
- فحص الصحة: `GET /api/health` → `{"ok":true,...}`

## واجهة الـ API
| المسار | الوصف |
| --- | --- |
| `POST /api/login` | `{username,password}` → `{token}` (صالح 30 يومًا، ويُمدَّد مع الاستخدام) |
| `GET /api/session` | التحقق من الجلسة |
| `POST /api/save` | حفظ `menu-data.json` (يتطلب `Authorization: Bearer <token>`) |
| `POST /api/upload` | رفع صورة base64 → `{path:"uploads/bb-..."}` |
| `POST /api/password` | تغيير كلمة المرور فورًا `{current_password,new_password}` |
| `GET /api/data`, `GET /api/health` | معلومات النسخة الحيّة وصحة الخدمة |

## النشر الآمن على السيرفر
```bash
sudo /opt/fadi-menu-v2/deploy/deploy.sh
```
السكربت: يأخذ نسخة احتياطية للكود والبيانات → `git reset --hard origin/<branch>` → يتأكد أن بصمة
`menu-data.json` لم تتغيّر → يعيد تشغيل الخدمة → يفحص `/api/health`، وإذا فشل يرجع للنسخة السابقة.

### أول تشغيل على سيرفر جديد
```bash
sudo mkdir -p /var/lib/fadi-menu
# نقل البيانات الحالية مرة واحدة فقط (إن وُجدت)
sudo cp /opt/fadi-menu-v2/menu-data.json /var/lib/fadi-menu/ 2>/dev/null || true
sudo cp -n /opt/fadi-menu-v2/img/bb-*.jpg /var/lib/fadi-menu/uploads/ 2>/dev/null || true
sudo cp deploy/fadi-menu2.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now fadi-menu2
```
نسخة احتياطية يومية (03:30): `deploy/fadi-menu-backup.service` + `.timer`.

## تعديل المحتوى
المحتوى الحيّ في `$DATA_DIR/menu-data.json` (والبذرة في `seed/menu-data.json`):

```json
{
  "menu": { "offers": { "label": "عروض مميزة", "items": [ { "key": "offer-family-shawma", "name": "وجبة عائلية شاورما", "desc": "...", "price": 250000, "offer": true } ] } },
  "images": { "offer-family-shawma": "assets/items/r1-13.jpg" },
  "settings": {
    "restaurant": { "name_ar": "مأكولات أطيب فادي" },
    "contact": { "phone": "0964405088", "whatsapp": "0964405087" },
    "section_images": { "offers": "img/cats/offers.jpg" },
    "branches": [ { "name_ar": "فرع كفر بطنا", "phones": ["0964405085"], "order_phone": "0964405088" } ]
  }
}
```

- لإخفاء صنف: `"hidden": true`.
- لإضافة صنف: ضيفه داخل `items` لنفس القسم، وضيف صورته في `images` بنفس `key`.
- الفروع: كل فرع إله `name_ar`، `phones` (أرقام التواصل)، و`order_phone` (رقم واتساب الطلبات — إذا فاضي بيستخدم أول رقم).
- الزبون بيختار الفرع جوّا السلة، والطلب بينرسل ع واتساب `order_phone` تبع الفرع المختار. إذا ما في فروع، الطلب بيروح ع `settings.contact.whatsapp` (وإذا فاضي من `phone`).

## لوحة التحكم
الرابط: `/admin/` على نفس الدومين (مثال: `https://fadi-menu.aliengineer.tech/admin/`).

- الدخول: `admin` + كلمة المرور الحالية. التحقق يتم على السيرفر، وكلمة المرور تُخزَّن كـ hash في
  `settings.admin.password_sha256`.
- **حفظ ونشر** = كتابة مباشرة على السيرفر + تحقّق فوري من أن الملف المحفوظ هو نفسه اللي انبعت.
  إذا فشل الحفظ يظهر شريط أحمر «ما انحفظ شي» مع سبب واضح — ما في رسالة نجاح كاذبة.
- **كلمة المرور**: من «الإعدادات» → «حفظ كلمة المرور الآن» (تتطلب الكلمة الحالية، 8 أحرف على الأقل).
  تُحفظ فورًا وتُختبر بإعادة تسجيل الدخول، وتبقى ثابتة بعد إعادة تشغيل الخدمة.
- **الصور**: المرفوعة تُحفظ في `$DATA_DIR/uploads/` وتظهر فورًا (الكاش يُحدَّث بمعرّف النسخة).
- **المسودات**: تُحفظ في المتصفح فقط، ولا تُطبَّق تلقائيًا — تُعرض كخيار «استخدم مسودتي / تجاهلها».

## تشغيل محلي
```bash
DATA_DIR=./.data PORT=8000 node server.js
# ثم افتح http://localhost:8000  و http://localhost:8000/admin/
```

## الملفات
- `assets/items/` — صور الأصناف (93 صورة).
- `img/cats/` — صور الأقسام (19 صورة).
- `img/logo-*.png` / `logo.svg` — الشعار.
