# SonderBe — Features and API

Moved from `CLAUDE.md`. Rules that apply everywhere stay there.

## API routes (`server/src/routes/`)

- `/api/profile` — GET own, GET /:id (admin)
- `/api/checklist` — GET own, PUT upsert, GET /:userId (admin)
- `/api/submissions` — GET (own or all if admin), POST (optional auth), PATCH /:id (admin)
- `/api/documents` — GET own, POST /upload (multer 10MB), DELETE /:id, GET /:id/download, GET /user/:userId (admin), PATCH /:id (admin)
- `/api/admin` — GET /stats, /clients, /clients/:id (clients + investors; admins 404), /documents, /properties (CRUD incl. GET /properties/:id for the edit form), /properties/csv-upload, /investors, /csv-uploads, /ads (CRUD), GET /licenses?status=pending|verified|missing|all + GET /licenses/:id/history + PATCH /licenses/:id `{verified, license_number}` (409 `license_changed` if the number on file differs, so a number changed mid-check is never marked verified; writes via the `set_license_verification` RPC)
- `/api/investor` — GET /properties (search/filter/paginate), /properties/:id, /stats, /subscription
- `/api/stripe` — POST /create-checkout, /webhook (raw body), /portal
- `/api/match` — homeowner (role client): GET own request + consent text + chosen professional + timeline + documents, POST choose a professional (`professional_id`, consent required; creates the request already `claimed`), PATCH /documents/:docId (mark sent + note), DELETE withdraw
- `/api/leads` — subscribed professional (investorOnly): GET open leads in service counties (category counts only) + own clients (contact, item-level checklist, stage, timeline, documents), PUT /service-area, GET/PUT /profile (directory listing; license change clears `license_verified`; listing needs the no-upfront-fee pledge), POST /:id/stage, POST /:id/documents (`{label}` or `{standard:true}`), PATCH/DELETE /:id/documents/:docId, POST /:id/claim (legacy open pool; same-category only, attorneys can't see or claim it), /:id/close. No release: a case never goes back to a pool (the homeowner consented to one professional). `professional_type` can't switch category (real estate ↔ legal) while the professional has active clients (409 `type_locked`); same-category changes and setting a first type are fine
- `/api/directory` — any logged-in user: GET ?county=&type= listed + subscribed professionals, A–Z (never paid ranking). `DIRECT_CONTACT_ONLY_TYPES` (attorneys, pending legal review) show contact details and can't be chosen
- `/api/services` — GET ?county= active service ads (shuffled, counts views), POST /:id/click. Not `/api/ads`: ad blockers drop requests under `/api/ads/`
- `/api/me` — homeowner only: GET (profile, info, extra emails, household, team), PUT /info, GET /documents (list built from the household), POST/DELETE /emails, POST/PUT/DELETE /household/:id, POST/PUT/DELETE /team/:id
- `/api/brokerage` — GET/POST /invite/:token + /join (any logged-in user; invite email must match), then investorOnly: GET/POST/PUT /, POST /logo, POST/DELETE /invites, DELETE /agents/:id, POST /leave, GET /clients (broker's team view: per-agent counts and stages only, never homeowner names or details, since homeowners consented to one professional)

## Directory + case tracker (built 2026-11-15, branch `directory-and-tracker`)

Homeowner picks a professional from a county directory (`/portal/match`) → sees stage progress, next step, a document
checklist (homeowner ticks "sent", professional ticks "received"; files never touch SonderBe) and a timeline. Professionals:
`/investor` (My Clients, case manager per client) and `/investor/listing`. Sponsored service ads at `/portal/moving`.
Migration `003_directory_and_tracker.sql` (profile listing fields, `match_requests.stage/next_step/outcome`, `case_events`,
`case_documents`, `service_ads`, `increment_ad_counter`). Legal reasoning: the attorney brief Claude Doc linked in memory.
- License verification: admin screen `/admin/licenses` (`LicenseManager.tsx`) lists agents, brokers and attorneys with a
  link to the DRE or State Bar public lookup and Mark verified / Remove verification. Migration 008: `profiles.license_verified_at/_by`
  (who/when) and `license_checks` (every verified / removed / cleared action, shown under "History"). Staff actions go through
  the `set_license_verification` RPC (update + history row in one transaction); a DB trigger clears a verified license and logs
  `cleared` whenever `license_number` or `professional_type` changes, on any code path. 003–008 are not applied to the live project.

## Homeowner information, multiple professionals, brokerages (2026-11-15, same branch)

Migration `004_homeowner_info_teams_brokerages.sql`. Decisions: household income = who earns + income TYPE, never amounts;
one SonderBe case per category (`match_requests.category` real_estate | legal, `CATEGORY_OF` in matching.ts); attorneys
stay direct-contact (homeowner records them in `team_contacts`, SonderBe never contacts them); broker owns a `brokerages`
row and pays, agents join by invite link (`/#/join/<token>`) and are covered via `access.ts` `professionalsWithAccess`
(used by `investorOnly` and the directory).
- `household.ts` `documentsForHousehold` builds the document list (one set per earner + contribution letter for
  non-borrower earners); `guessDocType` labels typed documents; doc types drive the example viewer
  (`src/lib/documentTypes.ts` + `components/case/DocumentExample.tsx`, all sample data made up).
- A professional sees contact details, checklist, documents and notes for an ACTIVE case only. Once it's withdrawn or closed (by
  either side, or because their access ended) `GET /api/leads` returns just the name, county and outcome (since 2026-12-31)
- Professionals see "My Information" only on requests whose stored consent text contains "My Information"
  (`MY_INFORMATION_CONSENT_MARKER`); older requests consented to less.
- Images: public bucket `profile-images` (created by 004); backend uploads only, type sniffed from bytes (`images.ts`).
- Hardship letter (`/portal/hardship-letter`) is generated client-side and never stored.
- **Professional portal** (`/investor`; professionals visiting `/portal` are redirected there): Dashboard (`GET /api/leads/summary`),
  Clients (`/investor/clients#case-<id>`), Documents (every client's checklist, filtered: to review / waiting / due for update /
  received), My Information (`professional_info`: office, phones, fax, document email + instructions shown to their clients,
  plus the public listing; `/investor/listing` redirects there). Migration `005_pro_info_document_rounds_notes.sql`.
- **Document rounds:** "Request again" (`POST /api/leads/:id/documents/:docId/request-again {reason}`) starts a new round
  (sent/received cleared, `last_received_at` kept, `case_document_history` logs every action). `refresh_days` (defaults per
  type in `household.ts DEFAULT_REFRESH_DAYS`, e.g. bank statements 30) makes a received copy show "due for update";
  `POST /:id/documents/request-updates` re-requests all due documents for a client.
- **Notes:** `case_notes` per case, optionally per document; both sides post (`/api/leads/:id/notes`, `/api/match/:id/notes`);
  unread = the other side's notes after `*_notes_read_at`.
- Dark mode choice is stored in localStorage `sonderbe-theme`, applied by a script in `index.html`.

## Investor Portal (data features, now hidden from nav)

- Subscription-gated portal for paid investors to search distressed property data
- Data types: foreclosure NOD, foreclosure NOT, probate, tax lien, tax sale
- Counties: Los Angeles, Orange, Riverside, San Bernardino, San Diego, Ventura
- Admin uploads data via CSV or manual entry
- Stripe handles subscriptions (checkout, webhook, billing portal)
- Webhook promotes the role to 'investor' on checkout. Since 2026-11-15 it no longer demotes on cancel: it records
  `past_due_since` / `ended_at` and `access.ts` decides access (active, 14-day grace while payments fail, 14-day read-only
  after it ends, then ended). Read-only = GET only via `investorOnly` (402 `code: read_only` on writes), hidden from the
  directory. Homeowners see "account no longer active" and can choose someone new; after read-only ends the case closes
  (`closed_reason = 'professional_inactive'`) via `cases.ts closeCasesOfEnded`, run on homeowner/professional reads and
  BEFORE anything that restores access (Stripe renewal, demo skip-payment, joining a brokerage), so a renewal never
  reopens old cases. Choosing someone new keeps the document list (reset to
  "to send") and deletes the old professional's notes/timeline/history. Brokerage agents follow their broker's state. An agent who leaves or is removed gets 14 days read-only from `profiles.left_brokerage_at` (migration 007). Ending after a payment failure dates `ended_at` from the end of grace, so grace + read-only is at most 28 days; never-paid (`incomplete`) subscriptions get no read-only period. Re-picking: the old case's notes/timeline/history are deleted only after the new pick is saved; a pick that pushes a professional past `MAX_ACTIVE_CLAIMS` (concurrent picks) is undone.
- One subscription per professional: `create-checkout` expires checkout pages left open, asks Stripe for a live subscription, and
  answers 409 `already_subscribed` (or the billing portal's address if their payment is failing). Webhook events about a subscription
  other than the linked `stripe_subscription_id` are ignored unless the linked one has ended; if the linked one ends while another is
  still paid, access moves to that one.
- **Demo payment bypass:** `DEMO_MODE=true` (only in `server/.env.test.local`) shows "Skip payment (test only)" on
  `/investor/subscribe` (`POST /api/account/demo-subscription`). `account.ts demoMode()` refuses it for the live project
  ref no matter what the env says. Never set DEMO_MODE on Render.
- Ads are managed by admins at `/admin/ads` (`/api/admin/ads` CRUD; blocks loan/debt/credit-repair/cash-buyer ads; movers
  need a Cal-T number to go live). Each ad has a private report link `/#/ad-report/<token>` (`GET /api/services/report/:token`,
  no login). Self-serve advertiser portal deliberately not built yet (revisit at ~15–20 advertisers). Migration 006.

## Key Frontend Files

- `src/App.tsx` — routes (/, /login, /signup, /forgot-password, /reset-password, /portal/*, /admin/*, /investor/subscribe, /investor/*)
- `src/main.tsx` — HashRouter + AuthProvider
- `src/contexts/AuthContext.tsx` — auth state, profile, session, isAdmin, isInvestor flags
- `src/hooks/useAuth.ts` — re-exports `useAuth` from AuthContext
- `src/lib/constants.ts` — checklistData (5 categories), faqData, optionsData, situationOptions, resourcesData
- `src/components/layout/ProtectedRoute.tsx` — auth guard with optional `requireAdmin` and `requireInvestor` props
- `src/pages/InvestorPage.tsx` — investor portal container (Dashboard, Search, Property Detail, Subscription)
- `src/pages/InvestorSubscribePage.tsx` — subscription checkout page
