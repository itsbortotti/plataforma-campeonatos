# SFL

Next.js in `frontend/` deploys to Render `sfl-web-qef2`. Fastify + Prisma in `backend/` deploys to Render `sfl-api-qef2`. Postgres. Site: https://sflcampeonato.com.br. Master login: `/master/login` → `/admin`.

Read this file, then open only the paths below. Do not walk the tree.

## How to work

- One small PR per concern. Branch off current `origin/main`: `cursor/<slug>-7dc6`.
- Do not edit a migration that already shipped. Do not commit secrets.
- Run only the check for the files you changed. Skip `next build` and the full vitest suite unless the task is a release check.
- npm, lockfiles in `backend/` and `frontend/`. No root package.

## Map

| Topic | Where |
| --- | --- |
| Sponsors | Defaults: `backend/src/services/sponsor-brand.ts`, `frontend/src/lib/brand.ts`. Saved list: `backend/src/services/system-settings.ts` (`sponsors_json`, row `default`). A saved list is not refilled — deletions stay deleted. Logos: `frontend/public/patrocinadores/`. Admin: `frontend/src/app/admin/configuracoes/`, `frontend/src/components/admin/SystemSettingsForm.tsx`. Cards: `frontend/src/components/sponsors/`. |
| Live súmula | Page: `frontend/src/app/admin/partidas/[id]/live/` (`layout.tsx` allows `user.role === admin` or membership `owner` / `league_admin`; never `catch` a Next `redirect()`). UI: `frontend/src/components/admin/MatchLive.tsx`. Timer API: `backend/src/routes/live.ts`. |
| Auth, roles | Login/session: `backend/src/routes/auth.ts`, `backend/src/core/auth.ts`. Memberships: `backend/src/services/memberships.ts`. Capability catalog: `backend/src/services/role-permissions.ts`. API gates: `backend/src/services/admin-access.ts`. UI gates: `frontend/src/lib/access.ts`, `frontend/src/components/admin/AdminAccessGate.tsx`. Account role is `admin` or `user`. Day-to-day access is membership `owner` or `league_admin`. |
| System settings | `backend/src/services/system-settings.ts`. |
| Uploads | Render disk mount `/var/data`. `UPLOAD_DIR=/var/data/uploads`. Dirs: `backend/src/core/upload-dirs.ts`. `POST /api/storage/player-photos`, `/api/storage/system-logo`, `/api/storage/sponsor-logo` in `backend/src/routes/storage.ts`. Anything else on the API disk is wiped on deploy. |
| Social | `frontend/src/lib/social.ts` — `SOCIAL`, `FEATURED_VIDEOS`. |
| Public site | `frontend/src/app/(public)/`. |
| Admin shell | `frontend/src/app/admin/layout.tsx`. Team login: `/time/login`, captain UI `frontend/src/app/capitao/`. |

## Checks

From the repo root, after `.cursor/install.sh` (or the same three commands):

- Backend types: `npm run build --prefix backend`
- One backend test: `npm test --prefix backend -- src/services/<file>.test.ts`
- Frontend types: `npm exec --prefix frontend -- tsc --noEmit --pretty false`
- Frontend lint, one path: `npm exec --prefix frontend -- eslint <path>`
- Frontend has no unit-test runner.

## Migrations

- New folder only: `backend/prisma/migrations/<YYYYMMDDHHMMSS>_<snake>/migration.sql`
- API boot applies them once: `backend/entrypoint.sh` runs `npx prisma migrate deploy`.
- Keep SQL idempotent. `npm run db:generate --prefix backend` needs no database.

## Deploy

Merge to `main` auto-deploys both Render services. Blueprint names in `render.yaml` are `sfl-web` and `sfl-api`. API `GET /health` returns `{ ok: true, service: "sfl-backend" }`. The site rewrites `/health` to that API (`frontend/next.config.ts`).

## VM

`.cursor/environment.json` runs `.cursor/install.sh` (`npm ci` in both packages, then `prisma generate`). No `start`. Environment builds snapshot that install so later agents skip it.
