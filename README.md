# Bobby’s Post Lab

[**Open the live demo**](https://post-lab-amber.vercel.app) · [Run locally](#run-locally) · [How rendering works](#how-rendering-works)

PostLab is a browser-based editor for **1080 × 1350** visual posts. Start from a template, arrange text, diagrams and data on a 4:5 artboard, then download a PNG or SVG. Each preset keeps a separate draft in your browser.

![Desktop editor showing the Headline preset, typography controls and live artboard](docs/screenshots/editor.png)

## Make a post

1. Pick **Data Snapshot** to try a table and chart together, or **Blank Post** to start from scratch.
2. Edit the masthead, reorder blocks and choose a theme. On a phone, use **Zoom in** to inspect the artboard, scroll within it and tap **Fit** to return.
3. Check the preview. PostLab flags overflowing content and invalid chart bounds before export.
4. Download a **PNG** to publish a flat image or an **SVG** to keep the text and shapes editable.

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

Use Node.js 24 and Bun 1.5 (the versions used for verification). From the repository root, run

```sh
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

Open [localhost:3000](http://localhost:3000). The editor needs no API key, environment file, database server or sign-in. The development server listens on all interfaces for hosted development. Use a trusted network.

| Command | Purpose |
| --- | --- |
| `bun run typecheck` | Check TypeScript without emitting files. `bun run lint` runs the same check. |
| `bun run test` | Run the Node test suite through `tsx`. |
| `bun run build` | Produce the static site in `dist/`. |
| `bun run preview` | Serve the production build locally. |

## Deploy to Vercel

1. Import the GitHub repository into Vercel and select the **Vite** framework preset.
2. Keep the existing `bun.lock`. Set the install command to `bun install --frozen-lockfile --ignore-scripts`, the build command to `bun run build` and the output directory to `dist`.
3. Select **Deploy**. No API key or environment variables are required.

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
- **SVG files are inspectable.** PostLab renders image frames into transparent PNGs at up to four times artboard density. This removes the original file and pixels outside the crop. Visible image layers, text and embedded font files can still be extracted. Use fonts you have permission to redistribute. For sensitive material, redact the source before importing it and share a flattened PNG.
- **Rendering varies by viewer.** Some SVG viewers substitute fonts or ignore embedded styles. Bundled SVG font embedding targets Latin subsets. Choose PNG when exact appearance matters.

## Testing

The [block sizing suite](src/lib/blockLayout.test.ts) checks resizing, resets, chart labels and saved settings. The [layout suite](src/lib/quizLayout.test.ts) covers presets, themes, wrapping, chart scales, image placement, font validation and SVG output. The [persistence suite](src/lib/persistence.test.ts) covers reloads, stale tabs, failed saves, shared assets and fallback storage.

For a browser smoke test, open Data Snapshot, change chart types and reload. Add an image and custom font to a blank draft, crop the image and download both formats. Check the PNG dimensions, inspect the embedded SVG image and repeat at a phone width. Browser interactions are separate from the Node suite.
