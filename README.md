# Bobby’s Post Lab

[**Open the live demo**](https://post-lab-amber.vercel.app) · [Run locally](#run-locally) · [How rendering works](#how-rendering-works)

PostLab is a browser-based editor for **1080 × 1350** visual posts. Start from a template, arrange text, diagrams and data on a 4:5 artboard, then download a PNG or SVG. Each preset keeps a separate draft in your browser.

![Desktop editor showing the Headline preset, block controls and live artboard](docs/screenshots/editor.png)

## Make a post

1. Pick **Data Snapshot** to try a table and chart together, or **Blank Post** to start from scratch.
2. Reorder content in **Blocks**, choose the post theme and fonts in **Design**, and edit the masthead in **Details**.
3. Check the preview. PostLab flags overflowing content and invalid chart bounds before export.
4. Open **Export** and download a **PNG** to publish a flat image or an **SVG** to keep the text and shapes editable.

On a phone, tap **Blocks**, **Design** or **Details** to open the inspector. Expand it for more room or close it to see the full post. Use **+** to zoom in and tap the percentage to fit the artboard again.

The header’s **Light**, **Dark** and **System** settings change the workspace only. PostLab remembers this preference in your browser. **System** follows the device appearance.

Open **Size & spacing** on a block to adjust its width and typography, padding or plot height. In a table, choose **Custom** under **Column widths** to redistribute space between columns. Images have dedicated size and crop controls. **Reset layout** restores the block’s sizing without removing its content.

| Tool | Options |
| --- | --- |
| Presets | Headline, Comparison, Table, Blank Post, Hero Number + Steps, Myth vs Fix / Checklist, Code Review / Fact Check, Data Snapshot |
| Blocks | Headline, body, tags, comparison card, table, hero number, list, code, chart, image |
| Themes | Sky Paper, Warm Paper, Navy Blueprint, Studio Vellum, with grid and accent controls |
| Charts | Horizontal bars, vertical bars, line charts and histograms, with configurable labels and scale bounds |
| Typography | Separate headline and body fonts, bundled typefaces and local TTF, OTF or WOFF2 files up to 5 MB |
| Images | PNG, JPEG or WebP up to 8 MB, with contain, cover, zoom, pan, alignment and captions |

<table>
  <tr>
    <td width="75%" valign="top"><img src="docs/screenshots/charts.png" alt="Data Snapshot in Navy Blueprint with a table and horizontal bar chart"></td>
    <td width="25%" valign="top"><img src="docs/screenshots/mobile.png" alt="Code Review in Warm Paper on a narrow phone viewport"></td>
  </tr>
  <tr><td>Data Snapshot · Navy Blueprint</td><td>Mobile · Warm Paper</td></tr>
</table>

## Run locally

Use Node.js 24. The repository uses Bun 1.5 and the checked-in `bun.lock`. From the repository root, run

```sh
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

### Windows Command Prompt

If Bun is unavailable, use npm from the repository root.

```bat
npm install --no-package-lock
npm run dev
```

This resolves the version ranges in `package.json` without creating a second lockfile. Use the frozen Bun installation above to reproduce the locked versions.

Open [localhost:3000](http://localhost:3000). The editor needs no API key, environment file, database server or sign-in. The development server listens on all interfaces for hosted development. Use a trusted network.

| Command | Purpose |
| --- | --- |
| `bun run typecheck` | Check TypeScript without emitting files. `bun run lint` runs the same check. |
| `bun run test` | Run the Node test suite through `tsx`. |
| `bun run build` | Produce the static site in `dist/`. |
| `bun run preview` | Serve the production build locally. |

With npm, replace `bun run` with `npm run` in the table. Stop the development server with Ctrl+C before reusing the same terminal.

## Deploy to Vercel

1. Import the GitHub repository into Vercel and select the **Vite** framework preset.
2. Keep the existing `bun.lock`. Set the install command to `bun install --frozen-lockfile --ignore-scripts`, the build command to `bun run build` and the output directory to `dist`.
3. Select **Deploy**. No API key or environment variables are required.

## Privacy-first analytics (optional)

The default build needs no environment variables and makes no analytics requests. Optional product analytics is a separate TypeScript Cloudflare Worker with a D1 database in [`analytics/`](analytics), disabled unless the production build is configured and each visitor chooses **Allow analytics**. **Privacy** in the editor header opens the consent and opt-out dialog, also offered by the first-visit banner.

- Only `visit`, `export_png` and `export_svg` events are sent. Exports are reported after a download completes. A request contains only a random visitor UUID and event UUID; drafts, text, artwork, images, file names, URLs, referrer and cookies are not sent. The Worker hashes the visitor ID, does not log requests and stores no IP or user-agent fields.
- Declining, **Turn off analytics**, local development and preview deployments collect nothing. Editing, local saving and PNG/SVG exports never wait for analytics.
- Metrics estimate browsers, not people. Pseudonymous rows expire after 90 days by default while identifier-free daily totals remain for [dashboard queries](analytics/queries/dashboard.sql). There is no public stats endpoint.
- Setup, deployment, metric definitions, quotas, security limits and rollback are documented in [docs/analytics.md](docs/analytics.md). The root `package.json` and `bun.lock` are untouched; Worker dependencies live only in `analytics/`.

## How rendering works

React owns the active preset and its typed blocks. A single layout engine measures text, calculates chart geometry and image placement, and produces a list of drawing instructions. The preview and both downloads use those positions, so they share line breaks and spacing.

```text
React controls → PostState → buildPostLayout → LayoutDocument
                                                ├─ React SVG preview
                                                ├─ Canvas 2D → PNG
                                                └─ cropped images + font CSS → SVG
```

| Source | Responsibility |
| --- | --- |
| [App.tsx](src/App.tsx) and [components](src/components) | Draft selection, editing, preview, save feedback and downloads |
| [defaults.ts](src/lib/defaults.ts) and [assetStore.ts](src/lib/assetStore.ts) | Preset seeds, draft migration, storage and asset persistence |
| [quizLayout.ts](src/lib/quizLayout.ts), [fontMetrics.ts](src/lib/fontMetrics.ts) and [textWrap.ts](src/lib/textWrap.ts) | Artboard layout, text measurement and overflow checks |
| [chartMath.ts](src/lib/chartMath.ts) and [chartAndImageLayout.ts](src/lib/chartAndImageLayout.ts) | Chart scales, bins, labels and image frames |
| [exportUtils.ts](src/lib/exportUtils.ts), [svgSerializer.ts](src/lib/svgSerializer.ts) and [svgFontEmbed.ts](src/lib/svgFontEmbed.ts) | Canvas drawing, image cropping, SVG markup and embedded fonts |

The UI uses React, TypeScript, Tailwind CSS and Lucide. Vite bundles the application and Fontsource assets.

## Storage and sharing

- **Drafts are local.** The editor saves drafts in localStorage and files in IndexedDB with a size-limited localStorage fallback. The editor does not send your files to an application server. Different browsers, profiles and site origins have separate storage. Clearing site data removes drafts.
- **Looking for an older draft?** Vercel and AI Studio use different website origins, so they do not share drafts. To reopen a draft saved on AI Studio, visit the [legacy AI Studio demo](https://bobbypostlab.ai.studio) in the same browser profile you used to create it.
- **Keep one editing tab open.** If storage fills up or another tab changes the saved workspace, check the warning and export before reloading. Downloads contain the finished post. They cannot restore an editable draft.
- **Removing an image** releases its local copy after the draft saves and no other draft references it. Resetting a preset affects that preset only. Deselect a custom font in every draft before removing it.
- **Missing assets block export for the affected post.** Replace or remove a missing image block, or choose an available font in **Design**. If a bundled font fails to embed, retry SVG or choose PNG.
- **SVG files are inspectable.** PostLab renders image frames into transparent PNGs at up to four times artboard density. This removes the original file and pixels outside the crop. Visible image layers, text and embedded font files can still be extracted. Use fonts you have permission to redistribute. For sensitive material, redact the source before importing it and share a flattened PNG.
- **Rendering varies by viewer.** Some SVG viewers substitute fonts or ignore embedded styles. Bundled SVG font embedding targets Latin subsets. Choose PNG when exact appearance matters.

## Testing

The [block sizing suite](src/lib/blockLayout.test.ts) checks resizing, resets, chart labels and saved settings. The [layout suite](src/lib/quizLayout.test.ts) covers presets, themes, wrapping, chart scales, image placement, font validation and SVG output. The [persistence suite](src/lib/persistence.test.ts) covers reloads, stale tabs, failed saves, shared assets and fallback storage. The [analytics suite](src/lib/analytics.test.ts) covers fail-closed configuration, consent gating, visitor rotation, opt-out, bounded retries, offline queueing and inert disabled behavior.

The optional Worker has its own isolated tests and typecheck:

```bat
cd analytics
npm ci --ignore-scripts
npm test
npm run typecheck
```

### Browser verification

The [workspace](tests/studio.browser.cjs), [block](tests/blocks.browser.cjs) and [release](tests/release.browser.cjs) tests use local Chrome with isolated browser storage. They serve files from `dist/` without a running Vite server. On Windows CMD, install the optional test driver separately from the project.

```bat
npm run build
npm install --prefix "%TEMP%\postlab-qa" --ignore-scripts --no-package-lock playwright-core@1.61.1
set "NODE_PATH=%TEMP%\postlab-qa\node_modules"
node --test --test-concurrency=1 "tests/*.browser.cjs"
```

The browser checks cover real downloads, local imports, shared images, draft conflicts, quota errors, keyboard focus, system appearance and responsive layouts. The [analytics browser checks](tests/analytics.browser.cjs) additionally build an enabled bundle in a temporary folder and simulate a production origin with an intercepted analytics endpoint; they do not modify `dist/` or contact Cloudflare. Test data stays in an isolated browser context. Native text-field undo and redo depend on the browser. Block changes have no undo history.

See the [release checks](docs/release-checks.md) for the tested environment, measured results and coverage limits.
