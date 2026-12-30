# AGENTS.md — Fadi Menu v2

## What this is
Static Arabic RTL restaurant menu (vanilla HTML/CSS/JS, no build step, no npm deps) + a small
Node HTTP server (`server.js`) that serves it and persists admin edits on disk.

## Critical: where data lives
Live data MUST stay outside the code directory. `DATA_DIR` (default `./.data`, production
`/var/lib/fadi-menu`) holds:

- `menu-data.json` — the live content (prices, images map, settings, admin password hash)
- `uploads/` — images uploaded from the admin panel (`bb-*.jpg`)
- `sessions.json` — login sessions (survive restarts)
- `backups/` — automatic snapshot taken before every save (keeps 30)

`seed/menu-data.json` is only the first-run seed. Never point the app back at the repo copy:
that was the original bug (client edits reverted after ~12h because a deploy overwrote them).

## Production
- Host `45.93.138.57`, code `/opt/fadi-menu-v2`, service `fadi-menu2` (port 3002),
  domain `https://fadi-menu.aliengineer.tech`.
- Deploy: `sudo /opt/fadi-menu-v2/deploy/deploy.sh` (backup → `git fetch` + `reset --hard FETCH_HEAD`
  → assert data hash unchanged → restart → `/api/health` probe → auto-rollback on failure).
- Backups: `fadi-menu-backup.timer` daily 03:30 into `/root/fadi-backups` (keeps 30).
- The server's git remote fetch refspec was originally pinned to one branch; `deploy.sh` uses
  `FETCH_HEAD` to work regardless. If you `git reset --hard origin/<branch>`, fetch that ref first.

## API surface
`POST /api/login` → `{token}` · `GET /api/session` · `POST /api/save` (raw menu-data object body,
Bearer token) · `POST /api/upload` (base64) · `POST /api/password` (`current_password`,
`new_password` ≥ 8) · `GET /api/data` · `GET /api/health`. Routes work under both `/api/…` and
`/admin/api/…`.

## Conventions
- Theme tokens live in `styles.css` / `admin/styles.css`: navy `#16386B`, orange `#F58220`,
  gold `#F5B22D`. Prefer the CSS variables over hardcoded hex values.
- Bump `?v=N` on `styles.css` / `app.js` in `index.html` and `admin/index.html` whenever you change
  assets — clients and the admin panel cache aggressively.
- Admin UI must never report a fake success: `/api/save` responses are verified against
  `settings.updated_ts` before the status banner turns green.
- After editing prices in production for testing, restore the original value.
