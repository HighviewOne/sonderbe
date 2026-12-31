# SonderBe — Deployment

Moved from `CLAUDE.md`.

- **Frontend**: Vercel — auto-deploys from `master` branch, repo `HighviewOne/sonderbe`
  - Env vars: `VITE_API_URL` = `https://sonderbe.onrender.com/api`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (holds the
    live **publishable** key `sb_publishable_…` since 2026-11-15; never a service-role/`sb_secret_` value)
  - Branch `directory-and-tracker` has Preview-only overrides of all four (test project, demo API, `VITE_DEMO_SITE=true`).
    The Add form defaults to Production: untick it, then pick the branch under Preview Branches
  - **Keys rotated 2026-11-15:** the service-role key was briefly shipped in the public bundle; legacy JWT keys are now
    disabled on the live project, Render + `server/.env` use an `sb_secret_` key in `SUPABASE_SERVICE_ROLE_KEY`
  - Note: `VITE_` env vars are baked in at build time — must redeploy after changing them
  - Vercel project was recreated (old one was connected to wrong repo); domain `sonderbe.vercel.app` reassigned
- **Backend**: Render Web Service — `https://sonderbe.onrender.com`
  - Repo: `HighviewOne/sonderbe`, root directory: `server`
  - Build: `npm install --include=dev && npm run build` (must include dev deps for TypeScript/@types), Start: `npm start`
  - Env vars: `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `FRONTEND_URL=https://sonderbe.vercel.app`
  - CORS configured via `FRONTEND_URL` env var
  - Render uses port from `PORT` env var (auto-assigned, currently 10000)
- **Demo site (2026-11-15)** for outside testers: https://sonderbe-git-directory-and-tracker-michael-altamiranos-projects.vercel.app
  (Vercel preview of `directory-and-tracker`, Deployment Protection off) → Render service `sonderbe-demo`
  (`https://sonderbe-demo.onrender.com`, branch `directory-and-tracker`, env: test project URL + its secret key, `DEMO_MODE=true`,
  `FRONTEND_URL` = the preview address; no Stripe keys). Both use the TEST Supabase project, so `npm run seed:demo` (and every
  `npm run test:api`) resets what testers changed. Pushing the branch redeploys both
- **Stripe webhook**: `https://sonderbe.onrender.com/api/stripe/webhook` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`
  - Signing secret stored as `STRIPE_WEBHOOK_SECRET` in Render env vars

## Database hosts

- Supabase project: `gfeeiyjhjapysiqxwiqi.supabase.co`
- Direct DB host (`db.gfeeiyjhjapysiqxwiqi.supabase.co`) is IPv6-only; use the Supabase connection pooler (`aws-1-us-east-1.pooler.supabase.com:5432`) for environments without IPv6
- `DATABASE_URL` is no longer used by the code (pg Pool removed); removed from `server/.env` 2026-09-24 and from Render 2026-11-08
- **Database backup** (nightly since 2026-12-31, 11:30 UTC): `ops/supabase_backup.sh` on hamptonserver
  (`~/sonderbe_backup/`) dumps the LIVE project's public, auth and storage schemas, test-restores the dump offline and keeps 14 days in
  `hamptonserver:~/backups/sonderbe/`; the Dell copies them to `~/backups/hamptonserver-sonderbe/` (30 days). The uploaded files in the storage buckets are NOT included. After changing the database
  password, rerun `ssh -t hamptonserver /home/highview/sonderbe_backup/setup.sh`.
