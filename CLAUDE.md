# SonderBe — Project Notes

This file holds what is always true: architecture, rules and gotchas. Read the matching note before working on that area:

- `docs/notes/features.md` — API routes, case tracker, documents, household info, brokerages, subscription lapse, ads, key frontend files. **Read before changing a route or any portal page.**
- `docs/notes/deployment.md` — Vercel, Render, demo site, Stripe webhook, env vars, DB hosts. **Read before deploying, pushing or touching env vars.**
- `docs/notes/status.md` — current state, open items, next steps, dated history. Read when asked what's left or why something was done.

Keep it that way: new dated history, test results and next steps go in `status.md`, feature behavior in `features.md`. Add a line here only if it is a rule or gotcha for most sessions.

## Never / always

- Pushing `master` deploys the live site; pushing `directory-and-tracker` redeploys the demo site testers use. Confirm before either.
- Migrations 003–008 are **not applied to the live project** (as of 2026-11-16). `master` needs them before that branch's code goes live.
- Never set `DEMO_MODE` on the live Render service. Never put a service-role or `sb_secret_` key in a `VITE_` variable (it ships in the public bundle).
- SonderBe never holds homeowners' financial documents: it tracks "sent" / "received" only.
- Household income is who earns and the income TYPE, never amounts.
- Homeowners consent to one professional. A case never returns to a pool, and brokers see counts and stages only, never homeowner names or details.
- Directory order is A–Z, never paid ranking. Attorneys are direct-contact only (pending legal review).
- `COUNTIES` / `SITUATIONS` are duplicated in `src/lib/constants.ts` and `server/src/matching.ts`; keep them in sync.
- Use theme tokens from `src/index.css` (`--color-surface`, `--color-heading`, `--tone-*`); never hard-code colors in `App.css`.
- Keep `.env.example` and `server/.env.example` in sync when adding env vars.

## Architecture

React 19 frontend + Express/TypeScript backend (`server/`) + Supabase (PostgreSQL, Auth, Storage).
Routing: React Router v6 with HashRouter. Hosted on Vercel (frontend) and Render (backend).

Auth (signIn, signOut, password reset) stays on the **frontend** via the Supabase SDK. All data operations (CRUD on profiles, checklist, submissions, documents, file storage) go through the **Express backend**.

## Server (`server/`)

- Express app on port 3001, uses Supabase **service role key** (bypasses RLS; authorization enforced in middleware)
- Entry: `server/src/index.ts`
- Config: `server/src/config.ts` (creates the `supabaseAdmin` client; the old `pg` Pool was removed)
- Middleware: `auth.ts` (requireAuth, optionalAuth — JWT verify via `supabaseAdmin.auth.getUser()`, both with try-catch), `adminOnly.ts` (checks `profile.role === 'admin'`), `investorOnly.ts` (checks investor role + active subscription, with try-catch), `errorHandler.ts` (handles multer 413, JSON parse 400, generic 500), `asyncHandler.ts` (wraps async route handlers to forward errors to Express error handler)
- Routes: `server/src/routes/`, described in `docs/notes/features.md`
- Dependencies: express, cors, helmet, multer, @supabase/supabase-js, dotenv, stripe, csv-parse, express-rate-limit
- Dev: tsx (watch mode), typescript
- Stripe webhook: `app.use('/api/stripe/webhook', express.raw(...))` in `index.ts` BEFORE `express.json()` — a router-level `express.raw()` alone does NOT work (json parses first, raw skips, signature check fails). Verified with a signed test event 2026-09-24
- Stripe client created lazily via `getStripe()` so a missing `STRIPE_SECRET_KEY` only breaks Stripe routes, not server startup
- Rate limiting (`express-rate-limit`): global 200 req/15min (skips the Stripe webhook) + submission limiter in `submissions.ts`. `app.set('trust proxy', 1)` so `req.ip` is the real client behind Render's proxy — **verify on Render that req.ip differs per client** (adjust the hop count if all requests share one IP)
- `auth.ts` caches roles for 30s; call `invalidateRoleCache(userId)` after any `profiles.role` change (the Stripe webhook does). Failed profile lookups are not cached
- Security: `helmet()` for security headers, CORS restricted to `FRONTEND_URL`, `express.json({ limit: '1mb' })` body size limit
- All route handlers wrapped with `asyncHandler` for consistent error forwarding
- Error responses sanitized — no raw DB/Supabase error messages sent to clients (logged server-side via `console.error`)
- Document uploads: MIME type whitelist (PDF, images, Word, Excel, CSV, plain text) + filename sanitization
- Property routes: field whitelist on create/update (no `req.body` spreading), sort column whitelist, pagination bounds-checking
- Investor routes: sort column whitelist, `isNaN` guard on equity filter parseFloat, pagination bounds-checking
- Submissions: input validation (string length limits, basic email format, phone length)
- Checklist: type validation (numbers/boolean) + bounds checking on index values
- Stripe webhook: a failed DB write returns **500** so Stripe retries the event (every handler is safe to run twice); unknown customers and a missing `userId` get 200 and a log line. `as any` replaced with `SubscriptionWithPeriod`. `tests/api/test_4_stripe_webhook.py` signs its own events with `STRIPE_WEBHOOK_SECRET` from `.env.test.local` (local-only value + placeholder `STRIPE_SECRET_KEY`). Checkout itself is covered by `test_6`, through `server/tests/stripe-stub.mjs` (a stand-in for the Stripe API that `dev:test` loads; it only acts on the placeholder key)

## Links within a page

HashRouter reads `<a href="#faq">` as a page called "faq" (blank or "Page not found"). Use `<Link to="/#faq">` (or `/portal/info#info-contact`); `ScrollToTop` in `App.tsx` scrolls to it.

## Frontend API Layer

- `src/lib/api.ts` — centralized fetch wrapper: `apiGet`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`, `apiUpload`
- Auto-attaches `Authorization: Bearer <token>` from the in-memory `src/lib/tokenStore.ts`, which `AuthContext` fills from `onAuthStateChange`
- Base URL from `VITE_API_URL` env var (defaults to `/api` for dev proxy)
- Vite dev proxy in `vite.config.ts`: `/api` → `http://localhost:3001`
- Only `src/contexts/AuthContext.tsx` (auth methods) uses the Supabase client directly. `src/lib/supabase.ts` creates it and exports the types; everything else goes through `api.ts`
- Don't call `supabase.auth.getSession()` alongside `onAuthStateChange`: it deadlocks in Supabase v2. `loading` must stay true until the profile fetch finishes, or route guards see a user with a null profile during Render cold starts

## Database

- Live Supabase project: `gfeeiyjhjapysiqxwiqi`. Test project (demo site + API tests): `yiwfzzfkkzkslqwjjcsy`. Both are on the free tier and pause when idle; `ops/supabase_keepalive.py` on hamptonserver pings them daily
- Schema: `supabase/schema.sql`, then `server/migrations/001`–`008` in order (run in the Supabase SQL Editor)
- Storage bucket: `client-documents`
- DB trigger `handle_new_user` auto-creates profiles on signup (role defaults to 'client'; admins must be promoted manually via DB update)
- Types defined in `src/lib/supabase.ts` (frontend) and `server/src/types.ts` (backend)
- Profile roles: `'client' | 'admin' | 'investor'`
- DB role `investor` = any subscribed professional; the UI says "Professional". Renaming the role was deliberately skipped
- **Known schema bug:** the `profiles` policy "Admins can view all profiles" selects from `profiles` itself, so any anon/authenticated query that evaluates it (profiles, and the admin clauses on contact_submissions/checklist_progress/documents) fails with `42P17 infinite recursion`. The app is unaffected (backend uses the service role; frontend only uses Supabase Auth). Fix if the frontend ever reads tables directly: a `SECURITY DEFINER` `is_admin()` function used by those policies. (revisit-when: `workarounds.py sonderbe-profiles-rls-recursion`)

## Product

Homeowner-first matching, sold to real estate professionals (mainly short-sale agents) by subscription. Homeowners never pay.
They pick a professional from a county directory (`/portal/match`), then both sides track stage, next step, documents and
notes. Document uploads are hidden (`DOCUMENT_UPLOADS_ENABLED = false`) and property-data pages are out of the nav; code kept for both.
Before launch: attorney review of the consent text and the model (Civ. Code §2945 foreclosure consultants, §2944.7 advance fees).

## Running locally

1. Create `server/.env` from `server/.env.example` with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `FRONTEND_URL`
2. Run the SQL files (see Database)
3. `cd server && npm install && npm run dev` (Express on port 3001)
4. `npm run dev` (Vite frontend with proxy)

- `.env.local` — frontend Supabase URL + anon key (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)
- `server/.env` — backend Supabase URL + service role key + PORT + Stripe keys (gitignored)

## Tests and checks

- **API tests:** `server/tests/api/test_*.py` (Python stdlib only, 6 suites; `test_6_checkout_closed_cases.py` uses only its own accounts, so it can run alone without reseeding; `test_5_rpc_lockdown.py` checks every SQL function is blocked for the publishable key and logged-in users). `cd server && npm run test:api` with the
  backend running via `npm run dev:test`; it reseeds before each suite and at the end, and refuses the live project.
  Not in CI: it needs the test project's keys and a running backend (CI would need repo secrets; not set up).
  `RATE_LIMIT_MAX` in `.env.test.local` lifts the 200 req/15 min limiter for the suites.
- **Test environment:** separate Supabase project `yiwfzzfkkzkslqwjjcsy` (sonderbe-test). Keys in gitignored
  `server/.env.test.local` + `.env.test.local`. `npm run dev:test` in root and `server/` runs the app against it;
  `cd server && npm run seed:demo` wipes and recreates demo accounts (`*@example.com`, password `SonderDemo-2026`) and ads.
  The seed script refuses the live project ref.
- **CI** (`.github/workflows/ci.yml`, added 2026-09-24): on PRs and pushes to master runs `npm run lint` (root ESLint config covers `src/` and `server/src/`), frontend build (`tsc -b && vite build`), server build. Lint was cleaned to zero errors.
  - ESLint uses `eslint-plugin-react-hooks` v7 compiler rules: `set-state-in-effect` flags synchronous setState in effects, including inside `async` functions/useCallbacks called from an effect. Pattern used: effects call a non-async fetch that sets state only in `.then/.finally`; initial `loading` is `true`; separate `reload`/`retry` functions do the `setLoading(true)`.
