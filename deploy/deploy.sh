#!/usr/bin/env bash
# نشر آمن لمينيو فادي على السيرفر.
# الاستخدام:  sudo /opt/fadi-menu-v2/deploy/deploy.sh
# البيانات الحيّة في /var/lib/fadi-menu — لا يلمسها أي تحديث كود.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/fadi-menu-v2}"
DATA_DIR="${DATA_DIR:-/var/lib/fadi-menu}"
BRANCH="${BRANCH:-fix/persistence-and-theme}"  # بعد دمج الـPR بدّلها لفرع main
SERVICE="${SERVICE:-fadi-menu2}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3002/api/health}"
BACKUP_ROOT="${BACKUP_ROOT:-/root/fadi-backups}"

ts() { date +%F-%H%M%S; }

log() { printf '\033[1;36m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[deploy] ✗ %s\033[0m\n' "$*" >&2; exit 1; }

cd "$APP_DIR" || die "المجلد غير موجود: $APP_DIR"

# 1) نسخة احتياطية للكود والبيانات قبل أي شي
mkdir -p "$BACKUP_ROOT"
CODE_BACKUP="$BACKUP_ROOT/code-$(ts).tar.gz"
DATA_BACKUP="$BACKUP_ROOT/data-$(ts).tar.gz"
log "نسخة احتياطية للكود → $CODE_BACKUP"
tar czf "$CODE_BACKUP" --exclude=.git -C "$APP_DIR" . >/dev/null
log "نسخة احتياطية للبيانات → $DATA_BACKUP"
tar czf "$DATA_BACKUP" -C "$DATA_DIR" . >/dev/null

# 2) بصمة البيانات قبل التحديث
BEFORE_SUM="$(sha256sum "$DATA_DIR/menu-data.json" | awk '{print $1}')"
BEFORE_TS="$(node -e 'const d=require(process.argv[1]);console.log((d.settings&&d.settings.updated_ts)||0)' "$DATA_DIR/menu-data.json")"
log "بصمة البيانات قبل التحديث: updated_ts=$BEFORE_TS"

# 3) تحديث الكود فقط (البيانات خارج المجلد)
log "جلب آخر نسخة من git ($BRANCH)"
# FETCH_HEAD بدل origin/$BRANCH: الـrefspec على السيرفر مضبوط على فرع واحد فقط
git fetch --prune origin "$BRANCH"
git reset --hard FETCH_HEAD
log "الكود الآن على: $(git log --oneline -1)"
git clean -fdx -e node_modules -e .data >/dev/null || true

# 4) تأكيد إن البيانات ما انلمست
AFTER_SUM="$(sha256sum "$DATA_DIR/menu-data.json" | awk '{print $1}')"
[ "$BEFORE_SUM" = "$AFTER_SUM" ] || die "البيانات تغيّرت أثناء النشر! راجع $DATA_BACKUP"
log "✔ البيانات سليمة ولم تُلمس"

# 5) إعادة التشغيل وفحص الصحة
log "إعادة تشغيل $SERVICE"
systemctl restart "$SERVICE"

for i in $(seq 1 20); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
    log "✔ الخدمة تعمل — $HEALTH_URL"
    curl -sS "$HEALTH_URL"; echo
    log "تم النشر بنجاح ✅  (النسخ الاحتياطية في $BACKUP_ROOT)"
    exit 0
  fi
  sleep 1
done

log "✗ فشل فحص الصحة — رجوع للنسخة السابقة"
mkdir -p /tmp/deploy-rollback && rm -rf /tmp/deploy-rollback/* 
tar xzf "$CODE_BACKUP" -C /tmp/deploy-rollback
rsync -a --delete /tmp/deploy-rollback/ "$APP_DIR"/
systemctl restart "$SERVICE"
die "تم الرجوع للنسخة السابقة. راجع سجلات: journalctl -u $SERVICE -n 50"
