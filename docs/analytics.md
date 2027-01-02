# Privacy-first analytics

PostLab's editor, drafts, uploads and PNG/SVG exports stay local to the browser. Product analytics is an optional, separate TypeScript Cloudflare Worker with a D1 database in [`analytics/`](../analytics). It is off by default: the normal Vercel build contains no analytics UI, makes no analytics requests and does not read analytics storage until the production build is explicitly configured.

The default Vercel build needs no environment variables. To opt in, deploy the Worker, apply its D1 migration and set three **Production-only** Vercel variables. Preview and local deployments stay off because the client config fails closed.

## What is collected

Only after a visitor selects **Allow analytics** does the browser create a random visitor UUID and a random event UUID for each event. The request body has exactly three fields:

```json
{"event":"visit","eventId":"<uuid-v4>","visitorId":"<uuid-v4>"}
```

Allowed events are `visit`, `export_png` and `export_svg`.

- `visit` is queued once per page load when consent is granted, including after clicking **Allow analytics**.
- `export_png` and `export_svg` are queued by the export dialog only after `downloadLayoutPng` or `downloadLayoutSvg` resolves successfully. Failed or blocked exports are not sent. PNG and SVG are counted separately.
- The client sends JSON with `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `cache: 'no-store'`, `keepalive: true` and no cookies or custom headers beyond `Content-Type: application/json`.
- The browser does not include post text, artwork, images, file names, page URLs, referrer, account details or location. The Worker does not read or store IP addresses, user agents or request metadata, does not log requests and has no public stats endpoint.
- Like any HTTPS request, the network connection still reaches Cloudflare from the visitor's IP address. Cloudflare's edge necessarily handles normal connection metadata; the Worker application code does not persist or log it.

The Worker hashes the lowercased visitor UUID with SHA-256 over the string `postlab-analytics-v1:<visitorId>` and stores only the 64-character hex digest. The original visitor UUID is discarded. The hash is pseudonymous, not anonymous: it links events for one browser while the pseudonymous rows exist, and anyone who knows the UUID could recompute the hash. No salt secret is stored in the browser or Worker.

### Consent, storage and opt-out

The enabled client uses two localStorage keys:

| Key | Value | Purpose |
| --- | --- | --- |
| `bobbys-post-lab:analytics:consent:v1` | `granted` or `denied` | Explicit choice |
| `bobbys-post-lab:analytics:visitor:v1` | `{"id":"<uuid-v4>","lastUsedAt":<epoch-ms>}` | Random browser ID and inactivity time |

- Before consent is granted, the client reads only the consent key, removes any stale visitor record and does not create or read a visitor UUID.
- A stored visitor ID is reused while it is valid and `lastUsedAt` is less than 90 days old; its timestamp is refreshed on use. Invalid, expired or future-dated records are replaced after consent is granted.
- **Decline** and **Turn off analytics** save `denied`, clear queued events and retry timers, abort any in-flight request and remove the stored visitor ID. Re-allowing creates a fresh visitor ID, even if storage removal failed.
- **Privacy** in the header and the first-visit banner open the same settings dialog. The banner is dismissible by choosing either Allow or Decline; the header control remains available to change the choice later. The banner and modal are keyboard reachable and fit narrow viewports and 200% root text size.
- If localStorage is blocked or full, the client catches the error and keeps consent and events in memory for that page load. In that environment the choice may not survive a reload.
- Analytics is best effort and never awaited by editing, saving or exporting. All public client methods are wrapped so analytics errors, storage quota errors, fetch failures and listener errors cannot change editor behavior or export results.

### Delivery, retries and offline behavior

The client keeps at most 20 waiting events (oldest dropped) plus one active request and sends them serially. Network failures and HTTP 5xx responses retry the same `eventId` up to three total attempts, with delays of 1.5 s and 5 s, so the Worker can deduplicate retries. Other 4xx responses and HTTP 429 are dropped without retrying. If the browser reports offline, events wait in memory and flush on the `online` event; closing the tab or losing in-memory events can drop them without affecting the editor. No service worker or persistent event queue is used.

### Build-time configuration and local/preview exclusion

The enabled client is selected only when all of the following are true at runtime:

- `import.meta.env.PROD === true` (a production Vite build);
- `VITE_ANALYTICS_ENABLED` trims to `true` (case-insensitive);
- `VITE_ANALYTICS_ENDPOINT` is an HTTPS URL whose exact origin and path are `<origin>/v1/events`, with a public hostname, no credentials, no port, no query and no hash;
- `VITE_ANALYTICS_PRODUCTION_HOST` is a bare public hostname; and
- `window.location` is HTTPS, has an empty port and its hostname exactly matches `VITE_ANALYTICS_PRODUCTION_HOST`.

Anything missing, malformed or unexpected resolves to the inert disabled client. Normal `vite dev`, `vite preview` on localhost and Vercel Preview deployments (different hostname) are therefore excluded even if variables exist. Set the three Vercel variables only for the **Production** environment. The production host defaults to `post-lab-amber.vercel.app`; if the site uses another custom production domain, change `VITE_ANALYTICS_PRODUCTION_HOST` and the Worker's `ALLOWED_ORIGINS` to the exact same bare host/origin.

## Worker endpoint and safeguards

`analytics/src/app.ts` exposes only `POST /v1/events` and `OPTIONS /v1/events` (CORS preflight). There are no query parameters, stats endpoints or other methods. Requests to other paths return `404`; other methods on the path return `405` with `Allow: POST, OPTIONS`. When `ANALYTICS_ENABLED` is not `true`, every request returns `404` before reading the database or adding CORS headers.

For enabled requests:

- **Origin allowlist:** `ALLOWED_ORIGINS` is a comma-separated list of exact HTTPS origins (no path, query, fragment, credentials or trailing slash). Missing, malformed, insecure, `null` or non-listed origins receive `403` with no CORS header. Allowed responses reflect the exact origin with `Vary: Origin` and never send `Access-Control-Allow-Credentials`. An empty allowlist fails closed.
- **Validation:** `Content-Type` must be `application/json` (a charset suffix is accepted). The body is capped at 1024 bytes by both declared `Content-Length` and a streamed read; oversized bodies return `413` and invalid UTF-8 returns `400`. JSON must be an object with exactly the keys `event`, `eventId` and `visitorId`; `event` must be in the supported allowlist and both IDs must be UUID v4 strings (uppercase is lowercased for deduplication). Extra keys, prototype keys, malformed JSON and unsupported events return `400` before any D1 write.
- **D1 safety:** all SQL uses prepared statements and bound values. Each request executes one D1 batch transaction; triggers and conditional inserts prevent partial accounting. Duplicate `event_id` values (retries or concurrent/duplicate tabs) return `202` without changing counts. Errors return generic JSON such as `{"error":"invalid_request"}` or `{"error":"server_error"}` with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`; internal error text and submitted fields are never echoed, and the Worker writes no logs.
- **Rate limits:** `MAX_EVENTS_PER_VISITOR_PER_MINUTE` (default 30, clamped 1-1000) is enforced against accepted events for the hashed visitor in the current clock minute inside the transaction. `MAX_DAILY_EVENTS` (default 2000, clamped 1-10000) caps accepted events per UTC day globally; once reached, new events and new visitor rows are rejected with `429` while duplicate retries still return `202`. The optional `INGEST_RATE_LIMITER` Cloudflare Rate Limiting binding allows 60 requests per 60 seconds per hashed visitor and rejects with `429` before D1; it is approximate/per-location. If the binding is unavailable or errors, the D1 minute and daily limits still apply.

### Security and abuse limits

- The `Origin` header is a browser CORS control, not authentication. A non-browser client can forge any header, so CORS alone does not stop scripted writes; abuse boundaries rely on payload caps, validation, per-visitor limits, the global daily cap and Cloudflare/D1 quotas.
- A scripted client can rotate random visitor UUIDs to evade the per-visitor minute cap and the optional platform limiter. The global daily cap stops writes after `MAX_DAILY_EVENTS`, but invalid or over-limit requests still consume Worker requests and some D1 reads. If abuse becomes a problem, disable analytics with the kill switch, lower the caps, or add Cloudflare WAF/edge rate limiting (not configured here).
- No bot detection, CAPTCHA or fraud scoring exists. Automated traffic, previews, privacy tools, ad blockers, forged events, shared browsers and cleared storage all distort counts.
- D1 free-tier daily limits are account-wide. A surge can exhaust quota; the Worker returns generic `500`/`429` responses and the client drops events after bounded retries without affecting editing or exports.
- The repository contains no analytics secrets or API tokens. The D1 `database_id` and rate-limit `namespace_id` in `analytics/wrangler.toml` are identifiers, not secrets; the placeholder `database_id` must be replaced before the first deploy.

## Data model

The single migration is [`analytics/migrations/0001_analytics.sql`](../analytics/migrations/0001_analytics.sql). It creates:

| Object | Columns / purpose |
| --- | --- |
| `visitors` | `visitor_hash` (64-char hex SHA-256, primary key), `first_seen_day`, `first_seen_at`, `last_seen_day`, `last_seen_at`, `expires_at`, `exported` (0/1), `first_export_day`, `exports_total` |
| `events` | `event_id` (primary key), `visitor_hash` (foreign key to `visitors`, cascade delete), `event_type` (`visit`/`export_png`/`export_svg`), `day`, `created_at`, `expires_at` |
| `visitor_days` | One row per `(day, visitor_hash)` with flags `is_new_browser`, `is_returning`, `is_new_returning`, `has_export`, `is_new_exporter`, `created_at`; foreign key cascades delete |
| `daily_stats` | Identifier-free aggregate counters per UTC `day`: `active_browsers`, `new_browsers`, `returning_browsers`, `new_returning_browsers`, `visit_events`, `png_exports`, `svg_exports`, `exporting_browsers`, `new_exporting_browsers`, `accepted_events` |
| `analytics_daily` view | Daily metrics with `visitor_to_export_rate` |
| `analytics_summary` view | Cumulative metrics across all `daily_stats` rows, including cumulative rate |

There are seven indexes: expiry indexes for purge, visitor/day lookup indexes, event type/day and visitor/created-at indexes for limits, and a `visitor_days` visitor index. Three triggers maintain counts atomically only on real transitions:

- `events_after_insert` runs only for a newly inserted event (a duplicate `event_id` no-op does not fire it). It updates visitor last-seen/expiry, inserts the day's `visitor_days` row once (setting new/returning flags only when the row is first created), increments event/export counters and marks export transitions once.
- `visitor_days_after_insert` increments daily active/new/returning browser counters only when a new visitor-day row is inserted.
- `visitor_days_after_export` increments daily exporting-browser counters only on the `has_export` 0 → 1 transition for that visitor-day.

Pseudonymous rows (`visitors`, `events`, `visitor_days`) are expired separately from aggregate `daily_stats`; deleting a `visitors` row cascades its days and events. `daily_stats` contains no identifiers and is never purged by the Worker.

## Metric definitions

All days are UTC days assigned by the Worker's receipt timestamp, not by the browser timezone. Counts are estimates and are never reported as unique people.

| Metric | Definition | Notes |
| --- | --- | --- |
| Daily estimated unique browsers (`estimated_unique_browsers`) | Distinct `visitor_hash` values with at least one accepted event on that UTC day (`daily_stats.active_browsers`) | One browser = one stored visitor UUID hash. Clearing site data, another browser/profile, or inactivity past retention/90-day client rotation creates a new estimated browser. |
| Daily new estimated browsers (`new_estimated_browsers`) | Active that day whose `first_seen_day` equals that day | First day ever seen while their row exists. |
| Daily returning browsers (`returning_browsers`) | Active that day whose `first_seen_day` is earlier than that day | Counts every active day after the first, not distinct people. |
| Daily new returning browsers (`new_returning_browsers`) | Active that day whose first earlier active day is that day | The second distinct active day per visitor; summed cumulatively. |
| Successful PNG / SVG exports (`png_exports`, `svg_exports`) | Accepted `export_png` / `export_svg` events | Emitted only after a download resolves; retries share `eventId` and count once. Downloads can be repeated by the same browser, so this is an export count, not a browser count. |
| Successful exports (`successful_exports`) | `png_exports + svg_exports` | Daily and cumulative sums. Accumulates multiple exports per browser. |
| Estimated exporting browsers (`estimated_exporting_browsers`) | Distinct visitor hashes with at least one export event that UTC day | Cumulative `cumulative_estimated_exporting_browsers` sums `new_exporting_browsers` (first-ever export day), so aggregate totals do not drop when pseudonymous rows expire. |
| Visitor-to-export conversion rate (`visitor_to_export_rate`) | Daily `exporting_browsers / active_browsers`, `ROUND(..., 6)` | `0` when browsers were active but none exported; `NULL` when no browsers were active. It is an estimated browser rate, not a human conversion rate, and is not weighted across days. |
| Cumulative estimated unique browsers | `SUM(new_browsers)` over `daily_stats` | Sum of first-seen days, not a deduplicated lifetime identity count. A browser returning after its pseudonymous row expires can be counted as new again. Preserved after retention purge. |
| Cumulative returning browsers | `SUM(new_returning_browsers)` over `daily_stats` | Browsers counted on their first return day; preserved after retention purge. |
| Cumulative successful exports | Sum of daily successful export counts | Preserved after retention purge. |
| Cumulative visitor-to-export rate (`cumulative_visitor_to_export_rate`) | `SUM(new_exporting_browsers) / SUM(new_browsers)`, `ROUND(..., 6)` | First-time estimated exporting browsers divided by first-time estimated browsers; `NULL` when the denominator is zero. Not the average of daily rates and not affected by repeated exports or later returning days. |

Default dashboard queries live in [`analytics/queries/dashboard.sql`](../analytics/queries/dashboard.sql). Run statements individually in the Cloudflare D1 dashboard console or with `wrangler d1 execute`. There is intentionally no public stats endpoint.

## Retention and purge

`RETENTION_DAYS` defaults to 90 and is clamped to 1-365. Every event stores `expires_at = created_at + retention`; a visitor's `expires_at` is set when first inserted and slides forward on each accepted event. At the start of every ingestion batch the Worker deletes expired `events`, then deletes expired `visitors` (cascading their remaining events and `visitor_days`). There is no scheduled cron: if no events arrive, expired rows remain until the next ingestion request. Daily aggregate counters are never deleted by the Worker, so cumulative totals survive purging. Expired rows can still exist in D1 backups according to Cloudflare's backup retention; use `wrangler d1 export` if you need a copy before deleting a database.

## Estimated Cloudflare free-tier usage

These are published free-plan limits at the time of writing; check the Cloudflare dashboard because plan limits can change. No paid tier or third-party analytics SDK is used by this implementation.

| Resource | Free-plan limit (typical) | Default settings estimate |
| --- | --- | --- |
| Worker requests | 100,000 per day | At `MAX_DAILY_EVENTS=2000`, at most about 2,000 accepted POSTs plus browser preflights (roughly 4,000 requests) and rejected requests. A flood can still consume the daily request quota. |
| Worker CPU / memory | 10 ms CPU per request, 128 MB memory | Hashing a short string, JSON validation and one D1 batch; no CPU-heavy processing. |
| D1 rows read | 5,000,000 per day | Each accepted event runs a small batch with indexed expiry deletes, conditional inserts/lookups and trigger reads; well under the limit at the default cap, before abuse. |
| D1 rows written | 100,000 per day | Each event touches at most roughly 4-6 rows (event, visitor upsert, once-per-day visitor-day row, daily_stats row/update); 2,000 events is roughly 8,000-12,000 written rows per day worst case. Triggers and retries still deduplicate. |
| D1 storage | 5 GB total | Events are capped at 2,000/day, so at 90-day retention there are at most roughly 180,000 event rows plus visitor/day rows and tiny aggregate rows, far below 5 GB. |
| D1 databases | 10 | One database (`postlab-analytics`). |

Raising `MAX_DAILY_EVENTS` raises D1 writes, reads and stored rows proportionally; up to 10,000/day could approach ~40,000-60,000 writes/day plus retries and rejected requests, so keep the default unless you have verified your Cloudflare quotas. The optional Rate Limiting binding is free-plan-available only if your account/plan supports it; `analytics/wrangler.toml` can remove the `[[ratelimits]]` block (and the Worker ignores the missing binding) while D1 limits still enforce the hard caps.

## Windows Command Prompt setup and deployment

Prerequisites: Node.js 24, npm, a Cloudflare account with Workers and D1 enabled, and the repository checked out. Replace paths and placeholder `<...>` values with your own. Do not paste API tokens into files or commit them.

1. Install the isolated Worker dependencies and sign in to Cloudflare. The root `package.json` and lockfile are not touched by these commands.

```bat
cd /d C:\path\to\bobbys-post-lab\analytics
npm ci --ignore-scripts
npx wrangler login
```

2. Create the D1 database and copy the printed `database_id`:

```bat
npx wrangler d1 create postlab-analytics
```

Open `analytics\wrangler.toml` and replace `database_id = "00000000-0000-0000-0000-000000000000"` with the real ID. Keep `database_name = "postlab-analytics"`. If your account already uses rate-limit namespace `18473`, change `namespace_id` to another positive integer. If your production site is not `https://post-lab-amber.vercel.app`, set `ALLOWED_ORIGINS` to the exact production origin(s), comma-separated, with no trailing slash. If you want a custom Worker hostname, configure a Workers custom domain for the Worker and use its HTTPS origin in the frontend endpoint (optional; `workers_dev = true` gives a `workers.dev` URL).

3. Apply the migration remotely, check the bundle/config with a dry run, then deploy:

```bat
set CI=true
npx wrangler d1 migrations apply postlab-analytics --remote
npx wrangler deploy --dry-run
npx wrangler deploy
```

`wrangler deploy` prints the deployed URL, for example `https://postlab-analytics.your-subdomain.workers.dev`. The endpoint is `https://postlab-analytics.your-subdomain.workers.dev/v1/events`.

4. Set the frontend variables in **Vercel → Project → Settings → Environment Variables** for **Production only** (do not add them to Preview or Development):

```text
VITE_ANALYTICS_ENABLED=true
VITE_ANALYTICS_ENDPOINT=https://postlab-analytics.your-subdomain.workers.dev/v1/events
VITE_ANALYTICS_PRODUCTION_HOST=post-lab-amber.vercel.app
```

The endpoint must be HTTPS, use a public hostname, have no port, query, hash or credentials, and end in exactly `/v1/events`. The production host must be the bare hostname (no scheme or port) that the browser actually loads. Then trigger a new **Production** deployment from the Vercel dashboard (or `npx vercel --prod` if you use the Vercel CLI). Preview deployments remain analytics-free by design.

If deploying only the frontend is intended, stop after the Vercel production deployment; the Worker and frontend are independent and the default Vercel build works with analytics disabled.

### Post-deployment verification

Run read-only preflight and invalid-request checks first so no production analytics event is recorded:

```bat
curl -i -X OPTIONS "https://postlab-analytics.your-subdomain.workers.dev/v1/events" -H "Origin: https://post-lab-amber.vercel.app" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
curl -i -X POST "https://postlab-analytics.your-subdomain.workers.dev/v1/events" -H "Origin: https://post-lab-amber.vercel.app" -H "Content-Type: application/json" --data "{}"
```

The preflight should return `204` with `Access-Control-Allow-Origin: https://post-lab-amber.vercel.app`; the malformed POST should return `400` with a generic JSON error. A wrong-origin request should return `403` without an `Access-Control-Allow-Origin` header. After opening the production site and accepting analytics, inspect the aggregates:

```bat
cd /d C:\path\to\bobbys-post-lab\analytics
npx wrangler d1 execute postlab-analytics --remote --command "SELECT * FROM analytics_daily ORDER BY day DESC LIMIT 30"
npx wrangler d1 execute postlab-analytics --remote --command "SELECT * FROM analytics_summary"
```

## Local verification commands

From the repository root (Windows Command Prompt):

```bat
npm test
npm run typecheck
npm run build
npm install --prefix "%TEMP%\postlab-qa" --ignore-scripts --no-package-lock playwright-core@1.61.1
set "NODE_PATH=%TEMP%\postlab-qa\node_modules"
node --test --test-concurrency=1 "tests/*.browser.cjs"
```

From `analytics\`:

```bat
npm ci --ignore-scripts
npm test
npm run typecheck
```

The Worker tests cover migrations/triggers/views against a temporary local Wrangler D1 database, deduplication, simultaneous events, retries, export failures, retention, limits, malformed requests, origin/CORS checks and D1 failure handling. The root analytics tests cover config fail-closed behavior, consent gating, visitor rotation, opt-out, retries/backoff, offline queueing, storage quota errors, scheduling/listener failures and the inert disabled client. The browser suite builds an enabled bundle in a temporary directory and serves it from a simulated production HTTPS origin with an intercepted analytics endpoint; it verifies consent UI, exact request payloads, successful and failed exports, opt-out/re-allow, offline/retry behavior, responsive text scaling and the default disabled build. Browser tests do not contact Cloudflare.

## Kill switch and rollback

1. **Turn off collection at the Worker:** set `ANALYTICS_ENABLED = "false"` in `analytics\wrangler.toml` (or in the Worker's dashboard variables) and redeploy:
   ```bat
   cd /d C:\path\to\bobbys-post-lab\analytics
   npx wrangler deploy
   ```
   The Worker returns `404` for every request without touching D1 or applying CORS; the frontend keeps working and drops failed analytics requests. Other configuration can stay in place.
2. **Turn off the frontend UI and requests:** delete the three `VITE_ANALYTICS_*` Production variables in Vercel (or set `VITE_ANALYTICS_ENABLED=false`) and trigger a new Production deployment. The old production deployment can also be rolled back instantly in Vercel. Existing browsers may still have the two analytics localStorage keys; a disabled build never reads or writes them, and visitors can clear site data to remove them.
3. **Remove or restore the Worker:** after disabling collection, redeploy a previous Worker version from version history/dashboard or `npx wrangler rollback` if your Wrangler version supports it. To delete the Worker entirely, run `npx wrangler delete` from `analytics\`; to delete the database too, export a backup first and then run `npx wrangler d1 delete postlab-analytics` (irreversible):
   ```bat
   cd /d C:\path\to\bobbys-post-lab\analytics
   npx wrangler d1 export postlab-analytics --remote --output postlab-analytics-backup.sql
   npx wrangler d1 delete postlab-analytics
   ```
   Migrations are forward-only; rolling back code that relies on a different schema requires restoring an exported database or adding a new migration. Disable collection before deleting or rolling back the Worker so browsers do not keep posting to a missing endpoint (failures are harmless to the editor but waste requests and may leave partial data).
4. **Recover after a bad deploy:** re-deploy the last known-good Worker code with `npx wrangler deploy`, or disable analytics with the Worker kill switch and the Vercel variable removal above. The default Vercel build is fully functional without the analytics Worker or D1 database.
