# Release checks

Local Windows verification on `feature/canvas-workspace`, based on fetched `origin/main` at `e062b10`. All browser exercises used built files and sample content in isolated Chrome profiles. No production data or deployments were involved.

## Reproducible checks

Follow the [setup and browser test commands](../README.md#run-locally). Node 24.14.1, npm 11.11.0, Bun 1.5.0 and Playwright Core 1.61.1 were used.

| Check | Result |
| --- | --- |
| Isolated frozen Bun install | Passed with the existing lockfile and scripts disabled |
| Bun audit | 140 packages checked, no advisories reported |
| Node regression tests | 54 passed, 0 failed |
| Chrome browser tests | 20 scenarios passed, 0 failed. Node counts two parent tests for 22 total |
| TypeScript, production build, Git whitespace check | Passed |

The Node suites exercise rendering, bounds, draft migration, storage protection and asset validation. Chrome tests use all eight presets and ten block types, including table column weights, comparison layouts, four chart styles, signed decimal entry, custom score labels, resizing and resets. They check import, crop, font embedding, shared-image retention, stale tabs, simulated quota errors, a missing asset, failed font requests, malformed text, refresh, export blocking and recovery.

## Additional local checks

- Compared the artboard SVG contents, PNG bytes and SVG bytes to pre-redesign captures for eight sample presets and a resized custom-font post with a cropped image. Each was checked at 1440 px in Light and 375 px in Dark. All 54 comparisons matched byte for byte. Both downloads measured 1080 × 1350. The cropped SVG contained the visible blue region and excluded the red edges of the test image.
- Checked Light, Dark and System at 320, 375, 768 and 1440 px. Checked the inspector at 100% and 200% root font size, including 390 and 1024 px, and a short 568 × 320 landscape viewport. Verified native text undo/redo, keyboard navigation, dialog focus restoration and reduced motion in Chrome.
- axe-core 4.10.3 reported zero violations across 22 scans at 1440 px Light and 320 px Dark using WCAG 2.0 and 2.1 A/AA plus 2.2 AA tags. Contrast needed manual review in 16 scans, including SVG text and scrollable content. Seven editor palette pairs measured between 5.93:1 and 15.19:1. These spot checks do not establish WCAG conformance. Checklist targets measured 24 × 24 px desktop and 44 × 44 px on a phone viewport.
- Chrome 159.0.8154.113, local build, no simulated throttling. Vite reported 124.07 kB JavaScript and 40.21 kB CSS compressed with gzip, excluding fonts. The table uses five reloads per width, waiting for a reported first contentful paint and fonts, then observing another 500 ms. Input timings use 12 synthetic headline edits per width, measured to the next animation frame with the changed text confirmed in the SVG. These timings are local samples. Field Core Web Vitals were not measured.

| Viewport | Median first contentful paint | Range | Maximum sum of unexpected layout shifts | Median edit to next frame |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 960 | 164 ms | 160–744 ms | 0.00014 | 17 ms |
| 375 × 812 | 148 ms | 120–148 ms | 0.00011 | 17 ms |

An earlier timing run missed one first-paint entry. Both viewport series were repeated with an explicit wait for that entry. The results above are from the complete repeat.

[Desktop example](screenshots/charts.png) · [Phone example](screenshots/mobile.png)

## Privacy-first analytics verification

Added on `feature/privacy-first-analytics`, based on `origin/main` at `3510d38`. Local Windows verification only: nothing was committed, pushed, deployed or connected to a Cloudflare account or remote database. Node 24.14.1, npm 11.11.0, Wrangler 4.177.0, Playwright Core 1.61.1 and local Chrome were used.

| Check | Result |
| --- | --- |
| Root Node tests (`npm test`) | 70 passed, 0 failed (54 existing + 16 analytics) |
| Worker tests (`npm test` in `analytics/`) | 29 passed, 0 failed, including the migration applied through a temporary local Wrangler D1 database |
| TypeScript (`npm run typecheck` at root and in `analytics/`) | Passed |
| Production build (`npm run build`) | Passed; default disabled bundle 428.56 kB JS and 124.17 kB CSS, gzip 127.85 kB and 40.69 kB |
| Chrome browser tests (`node --test --test-concurrency=1 "tests/*.browser.cjs"`) | 27 passed, 0 failed (22 existing + 5 analytics) |
| Wrangler dry-run (`npx wrangler deploy --dry-run` in `analytics/`) | Passed; 9.65 KiB upload (3.08 KiB gzip), with D1, rate-limit and variable bindings resolved using the placeholder database ID |
| Worker audits (`npm audit` and `npm audit --omit=dev` in `analytics/`) | 0 vulnerabilities after overriding Miniflare's `ws` dependency to 8.23.4 |

The 16 analytics Node tests cover fail-closed production configuration, the inert disabled client, consent storage, visitor ID rotation, opt-out and fresh re-allow, bounded retry with stable event IDs, 4xx/429 handling, offline queueing, queue limits and storage/randomness/listener failures. The 29 Worker tests cover schema, indexes, triggers and views, deduplication across retries and concurrent tabs, daily/cumulative metrics, retention purging, per-visitor and global limits, rate-limiter success/failure, malformed and unauthorized requests, CORS and D1 failure handling. The five browser tests verify the default disabled build, consent-gated exact payloads, successful and failed PNG/SVG exports, opt-out across reloads and re-allow with a new ID, offline export and retry behavior, and responsive privacy UI at 100% and 200% text.

### Analytics verification limits

- Most Worker tests call `handleRequest` through an in-process `node:sqlite` adapter that applies the real migration and mirrors D1 batch transactions; a separate test applies the same migration with local Wrangler D1. Live Cloudflare D1 behavior, the optional Rate Limiting binding and the D1 dashboard console were not exercised.
- No Worker was deployed. Endpoint CORS and preflight responses are covered by Worker tests, but the browser suite fulfills intercepted analytics requests and Playwright did not expose the browser's preflight `OPTIONS` request. Verify the live preflight with the `curl` command in [analytics.md](analytics.md#post-deployment-verification) after deployment.
- The enabled browser bundle is built in a temporary directory, leaving `dist/` as the default disabled build. No real Cloudflare network calls, live bot traffic or physical devices were tested; counts remain estimates as described in [analytics.md](analytics.md).
- Root `package.json` and `bun.lock` are unchanged. Worker dev dependencies are isolated in `analytics/` via `package-lock.json`; the Worker has no runtime dependencies. Wrangler 4.177.0 currently pins Miniflare 5.20261217.1, which pins `ws` 8.23.1; `analytics/package.json` overrides only Miniflare's `ws` dependency to patched `ws` 8.23.4 until an upstream release updates it. No performance benchmark was run for the analytics addition.
- On the dependency-audit rerun, the browser suite passed with Microsoft Edge 159.0.4402.78 because the previously used local Chrome binary was no longer installed; a temporary launch-channel shim was used without changing repository test files.

## Limits

No physical devices, touch keyboards, screen readers, Safari or Firefox were tested. Root font scaling approximates enlarged text. Local performance measurements exclude public network delivery and real-device throttling. A registry audit covers known advisories only. Keep one editing tab open. Cross-tab conflict checks protect stale snapshots but simultaneous localStorage writes are not transactional. See [storage and sharing](../README.md#storage-and-sharing) for browser-origin isolation, crop privacy, font licensing and SVG viewer limitations.
