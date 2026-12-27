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

## Limits

No physical devices, touch keyboards, screen readers, Safari or Firefox were tested. Root font scaling approximates enlarged text. Local performance measurements exclude public network delivery and real-device throttling. A registry audit covers known advisories only. Keep one editing tab open. Cross-tab conflict checks protect stale snapshots but simultaneous localStorage writes are not transactional. See [storage and sharing](../README.md#storage-and-sharing) for browser-origin isolation, crop privacy, font licensing and SVG viewer limitations.
