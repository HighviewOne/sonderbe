# SonderBe — Status and history

Moved from `CLAUDE.md`. Dated entries are true as of their date.

## Open items (gathered from the entries below)

- Verify on Render: `req.ip` differs per client.
- Live site has the Stripe and password reset fixes (PR #2, merged 2026-12-31). Confirmed there the same day: a real reset
  email and new password, and a real test-mode checkout that the webhook turned into an active subscription with the right billing
  dates and the `investor` role. Cancelling it at once in Stripe ended the subscription and set the role back to `client`. Not tested
  on live: cancelling from the billing page. Since PR #5 (merged 2026-12-31) `master` also answers 500
  when a webhook can't save, so Stripe resends; not yet seen with a real Stripe resend. When merging the branches, keep
  `directory-and-tracker`'s version of `stripe.ts`. No live subscription rows existed on 2026-12-31, so nobody was stuck.
- Live database backup runs nightly since 2026-12-31 (first dump test-restored fine). The Dell copies them at 04:50.
- Before launch: notify a professional when a homeowner chooses them (no email code exists); privacy policy and terms pages.
- `react-router-dom` 6 to 7 (audit advisories).
- `investor.ts` `/stats` silently shows 0 when a per-type count fails (item 10).
- Apply migrations 003–008 to the live project before merging `directory-and-tracker`.
- Business: agent calls, attorney review of the consent text and letter (`docs/outreach/`).
- Decide where the untracked research docs in the repo root belong.

## 2026-12-31: fixes from the Meta Muse review (branch only)

- Checked Muse's report against the code. Fixed: closed cases still showed contact details; a second subscription was possible and
  cancelling one ended access; a failed save at checkout could lose a payment; a phone saved in My Information wasn't offered when
  choosing a professional; the dashboard didn't say a professional's account is inactive; no confirmation after "Ask for updated copies".
- Still open, probably one migration: clearing the previous professional's notes and handing over the case in one step, late writes
  landing in a reassigned case, a failed brokerage join using up its invite, the 10-client limit under simultaneous requests. Also:
  admin pages that show 0 or blank when a query fails.
- All six API suites passed after these fixes.

## 2026-12-31: foreclosure facts corrected (PR #4, live and demo)

- Reinstatement deadline, foreclosure timeline and credit claims in the FAQ and option cards; links to the closed California Mortgage
  Relief Program removed. Sources are in the PR. Headline, "Yes, you can stop foreclosure" and "Free Consultation" wait for the attorney.

## 2026-12-31: fixes from the Gemini Agent review (branch only)

- **Homepage links were broken, on the live site too:** "Explore Your Options", "Get Free Guidance", the header's section links and
  "Skip to main content" opened a blank page (live) or "Page not found" (demo). Fixed here, and for `master` in PR #3 (`fix-homepage-links`).
- Also fixed: checklist unusable by keyboard and screen reader; link color below 4.5:1 in light mode; an inactive professional's case
  still asked the homeowner to send documents and write notes; "Past_due" shown raw; `closeCasesOfEnded` reported success when a case
  could not be closed, so a renewing professional could get it back.
- Not fixed, wording for the attorney: "Keep Your Home. We're Here to Help.", "Yes, you can stop foreclosure…", "5 days before",
  "Request Free Consultation", credit score point drops, "License verified". Other smaller suggestions were not checked one by one.

## 2026-12-31: Supabase Site URL

- Both projects had Site URL `http://localhost:3000`, so email links led to a dead page. Each now has its own site's address
  (Authentication > URL Configuration); the Redirect URLs list is empty, which works. A full password reset passed on the demo site
  with a generated link; an email arriving in an inbox was not tested.

## 2026-12-30: checkout, password reset, dependencies (branch only)

- Stripe: `checkout.session.completed` threw `Invalid time value`, so a paying professional was never activated. Billing dates moved to
  the subscription's items in API 2025-03-31; `periodColumns()` in `stripe.ts` reads both places and never blocks activation.
  Compared old and new code with a signed event and a local stand-in for Stripe: 500 before, active + `investor` after. A real test-mode
  checkout is still to do.
- Password reset: the link's `/#/reset-password` plus Supabase's own `#access_token` hid the token. It now returns to `/`, and
  `PASSWORD_RECOVERY` opens the reset page; `AuthLinkPage` covers used or expired links. Checked in Chrome with a real link.
- `npm audit fix` in both packages (no major upgrades). Server: 0 known issues.
- `docs/testing/ai-review-roles.md`: role prompts for Meta Muse and Gemini Agent.

## Status (assessed 2026-06-12, updated 2026-09-24)

- **Supabase project `gfeeiyjhjapysiqxwiqi` was paused, not deleted** (free tier, inactivity). The user resumed it 2026-11-08; data and keys survived, so no env changes were needed anywhere. `001_investor_portal.sql` had never been applied — it and `002_agent_matching.sql` (which also enables RLS on 001's tables) were run that day. A resumed project takes a few minutes to answer reliably (521s, then PGRST002/PGRST205 schema-cache errors). Keep-alive: `ops/supabase_keepalive.py`, deployed to hamptonserver `~/sonderbe_keepalive/` (config there holds URL + public anon key), daily 16:15 UTC; emails after 2 failed runs and on recovery. The test project `yiwfzzfkkzkslqwjjcsy` (demo site + API tests) paused 2026-11-25; the same script now pings it too (`supabase_keepalive.py config-test`, 16:20 UTC).
- **Stripe checkout bug found and fixed in `server/.env`**: `STRIPE_PRICE_ID` was set to a product ID (`prod_Tsu6EoAt319qUL`) instead of a price ID — Stripe checkout rejects product IDs, so every checkout failed. Corrected to `price_1Sv8I9Hdn9u1Gfdher0BRAId` ($0/month test price on that product). The same wrong value is likely still in Render's `STRIPE_PRICE_ID` env var — fix there too.
- Render backend (`sonderbe.onrender.com`) and Vercel frontend both still deployed and responding (Render free tier cold-starts ~20s).
- Frontend typecheck and server build both pass.
- **Deployed 2026-11-08:** branch `hardening-and-review-fixes` merged to `master` via PR #1 (Vercel + Render auto-deployed). Verified live: 27/27 API checks against `sonderbe.onrender.com` (matching flow + Stripe checkout session in test mode, so Render's `STRIPE_PRICE_ID` is now a valid price), new frontend bundle on `sonderbe.vercel.app` pointing at Render, CORS OK. `DATABASE_URL` deleted from Render (old `master` crashed without it — Render kept the previous instance up until the merge). Still to verify on Render: per-client `req.ip`.
- **Code review 2026-09-24** of that batch found 10 issues; 8 fixed (committed on the branch above): Stripe webhook raw-body regression, rate limiters keyed on Render proxy IP, stale role cache after checkout, AuthContext 5s timeout rendering user-without-profile during Render cold starts, eager Stripe init crashing server, admin client detail 404 for investors, PropertyForm edit loading blank (UUID sent as `search`) and able to overwrite data, signOut not clearing state on error.
  - Still open: (7) reset-password redirect `/#/reset-password` may collide with Supabase's implicit-flow `#access_token` fragment — test with a real reset email once Supabase is rebuilt; (10) `investor.ts` /stats only checks the total count's error, per-type count failures silently show 0.
- **Dependencies** (2026-09-24): `npm audit fix` in both packages + `csv-parse` 6→7 (server has 0 vulns). Remaining frontend moderates need majors, deliberately deferred: `react-router-dom` 6→7 (open-redirect advisory) and `vite` 8 (esbuild dev-server advisory, dev-only).
- The `pg` Pool and package are removed (2026-09-24).
- `supabase/config.toml` exists from `supabase init` (local dev was being set up); supabase CLI is not installed, Docker is available.
- **Fixed**: `supabase.auth.getSession()` deadlocks in Supabase v2 when used alongside `onAuthStateChange`. Two fixes applied:
  - `AuthContext.tsx`: replaced `getSession()` + `onAuthStateChange` with `onAuthStateChange`-only initialization (Supabase v2 fires `INITIAL_SESSION` event automatically). The handler clears the 5s fallback timeout as soon as any auth event fires, so `loading` stays true until the profile fetch finishes (don't let route guards see a user with a null profile during Render cold starts)
  - `api.ts`: replaced `getAuthHeaders()` calling `supabase.auth.getSession()` — now superseded: auth headers come from the in-memory `src/lib/tokenStore.ts`, which `AuthContext` fills from `onAuthStateChange`. No longer imports `supabase` client.
- **Deployment verified**: Frontend (Vercel) + Backend (Render) fully working end-to-end — auth, portal dashboard, API calls all functional
- **Matching verified end-to-end 2026-11-08** against the real DB + local backend (26/26: consent/validation, county scoping, hidden contact before claim, atomic claim race, release/close/reopen, withdrawal hides details, role 403s, anon key blocked). User clicked through the UI locally (homeowner + professional demo logins) and approved it.
- **Next steps (2026-09-24, updated 2026-11-08):** (1) ~~rebuild Supabase~~ done (resumed); ~~fix Render `STRIPE_PRICE_ID`~~ done; (2) ~~merge~~ done 2026-11-08; still verify on Render: per-client `req.ip`, a completed checkout → investor promotion via webhook; (3) open items 7 and 10; (4) ~~keep-alive~~ done; (5) business validation: agent calls, attorney review of consent text + letter (`docs/outreach/`).
- Untracked in repo root: three June 2026 foreclosure research/timeline docs (`2026-06-1*-*.md/.html`) and `supabase/config.toml` + `.gitignore` — the user hasn't decided where they belong.

## Original product direction (2026-11-08, partly superseded)

Superseded since: homeowners now choose a professional from a directory instead of an open pool, and license verification is built.

Homeowner-first matching, sold to real estate professionals (mainly short-sale agents) by subscription. Homeowners
never pay and SonderBe does **not** hold their financial documents: the checklist tracks "have it ready" only, and the
matched professional collects documents directly. Flow: homeowner opts in (`/portal/match`, consent wording stored per
request from `server/src/matching.ts`) → professionals in that county see a readiness summary → one claims it and gets
contact details + item-level checklist → homeowner sees the professional's contact; withdrawing hides their details.
- Migration `server/migrations/002_agent_matching.sql` (`profiles.service_counties`, `match_requests`, RLS on with no policies).
- DB role `investor` = any subscribed professional; UI says "Professional". Renaming the role was deliberately skipped.
- Document uploads hidden via `DOCUMENT_UPLOADS_ENABLED = false` in `src/lib/constants.ts` (code kept). Property-data
  pages kept but out of the nav (`/investor/data`, `/investor/search`). COUNTIES/SITUATIONS duplicated in
  `src/lib/constants.ts` and `server/src/matching.ts` — keep in sync.
- Before launch: attorney review of consent text and the model (Civ. Code §2945 foreclosure consultants, §2944.7 advance
  fees); verify professionals' DRE licenses (not built); no admin view of match requests yet.

## Migrated Files (use API instead of direct Supabase)

- Hooks: `useChecklist.ts`, `useSubmissions.ts`, `useDocuments.ts`, `useProperties.ts`, `useSubscription.ts`
- Admin components: `AdminDashboard.tsx`, `ClientList.tsx`, `ClientDetail.tsx`, `DocumentsReview.tsx`, `SubmissionsList.tsx`, `PropertyManager.tsx`, `PropertyForm.tsx`, `CsvUpload.tsx`, `InvestorList.tsx`
- Investor components: `InvestorDashboard.tsx`, `PropertySearch.tsx`, `PropertyDetail.tsx`, `PropertyFilters.tsx`, `PropertyTable.tsx`, `SubscriptionStatus.tsx`
- `AuthContext.tsx`: `fetchProfile` uses `apiGet('/profile')`, signUp removed manual `profiles.insert()` (relies on DB trigger)
- Portal: `DocumentUpload.tsx` updated for new `getDownloadUrl(filePath, documentId)` signature
