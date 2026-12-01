# How Pleat Reader is built

A map of the code: the parts of the extension, how they talk, and where to look when you want to change something. The last section says why some choices were made. What each feature does is in [FEATURES.md](FEATURES.md); how to work on it is in the [README](../README.md#development).

## The parts

Pleat Reader is a Manifest V3 extension for Chrome 120 and later. It runs in five places:

| Part | Runs in | Entry | Job |
| --- | --- | --- | --- |
| Side panel | An extension page beside the tab | `src/panel/main.ts`, `App.svelte` | Contents, the reading-mode switches, Split with AI, Reading settings. It also runs all AI |
| Content script | Every `http(s)` page, isolated from the page's own scripts | `src/content/index.ts` | Reads the page, draws highlights, On page and Reader view |
| YouTube page script | YouTube's own page (`world: MAIN`) | `src/content/youtube-page-entry.ts` | Passes the caption replies YouTube's player receives to the content script |
| PDF reader | An extension page, `pdf.html` | `src/pdf/main.ts` | Opens PDFs with PDF.js and shows them in Reader view |
| Background worker | The extension's service worker | `src/background.ts` | Default settings on install, the toolbar icon, keyboard shortcuts |

Vite builds the side panel, the PDF page and the worker together. Each content script is built on its own as one classic script (IIFE), because manifest content scripts can't be modules (see `vite.config.ts`).

```text
src/map/          Contents from rules: sentences, headings, paragraph grouping, captions, coverage check
src/ai/           Optional AI: provider routing, prompts, reply validation, Points, caption punctuation
src/panel/        The side panel (Svelte): Contents, reading modes, Split with AI, settings
src/content/      The content script: page and video sessions, On page, Reader view, read aloud
src/content/extract/  Article extraction for Reader view: Readability, tables, images
src/pdf/          The PDF reader page: PDF.js, text blocks, Contents, polyfills, reload recovery
src/shared/       Panel/page messages, saved settings, themes, voice ranking, version handshake
src/background.ts Default settings, side panel behavior, keyboard shortcuts
public/           Manifest, icons, bundled fonts and their licenses
tests/            Unit tests, helpers and real-page fixtures
scripts/          Browser tests, feature coverage check, version sync, packaging, the layout's lint rules
docs/             The feature spec, this map, the README screenshot and the toolbar icon's drawing
```

## How they talk

The side panel shows the active tab. When it opens, or the tab changes, it connects a **port** to that tab. On a web page the content script answers; in the PDF reader's tab, the PDF page answers with the same messages. Every message type is in [`src/shared/messages.ts`](../src/shared/messages.ts).

```mermaid
sequenceDiagram
  participant Panel as Side panel
  participant Page as Content script (or PDF page)
  Panel->>Page: connect port "pleat-panel"
  Page-->>Panel: hello (version, is it a PDF)
  Page-->>Panel: contents (the Contents map)
  Panel->>Page: go / preview / reader / page (the reader picks a row or a mode)
  Page-->>Panel: state (current row, where the reader is, which mode)
  Page-->>Panel: points (a paragraph to make Points from)
  Panel->>Page: points (the reply, as it arrives)
  Panel->>Page: away (the panel is switching to another tab)
```

- **Versions.** `hello` carries `CONTENT_VERSION` (`src/shared/protocol.ts`). After the extension updates, a page still has the old content script; the panel sees the mismatch and offers **Refresh page**.
- **Leaving and coming back.** Before switching to another tab, the panel sends `away`, so the page keeps its reading mode. When the panel returns, the session sends its contents and state again, and repeats Points requests it never got an answer to. If the port closes without `away` (the panel closed), the page removes everything it drew.
- **AI runs in the panel.** The content script asks for Points or caption punctuation; the panel runs the model and replies ([why](#why-its-built-this-way)).
- **Keyboard shortcuts.** `chrome.commands` arrive in the background worker, which sends `pleat-command` to the tab with `chrome.tabs.sendMessage`.
- **YouTube captions.** YouTube serves captions only to its own player, so the page script copies the player's caption replies and posts them to the content script with `window.postMessage`. The content script asks for the latest ones if the panel opens after the player has loaded them.

## From text to Contents

Every source becomes the same thing: a list of `SourceBlock`s (headings, paragraphs and list items, in reading order; `src/map/types.ts`).

1. **Adapters** read the source.
   - Web pages: `src/content/units.ts` finds whole paragraphs on the live page, using Readability.
   - Videos: `src/map/captions.ts` turns a caption track into timed paragraphs.
   - PDFs: `src/pdf/blocks.ts` groups PDF text into blocks, with headings from bookmarks and font sizes.
2. **Rules** (`src/map`) build the Contents map without AI: sentences (`segment.ts`), then rows from headings, or from paragraphs and changes of vocabulary when there are none (`rules.ts`). `coverage.ts` checks that every sentence belongs to exactly one row.
3. **Split with AI** (optional, `src/ai`) proposes other rows for pages that have no headings or very long sections. `route.ts` decides whether AI may run, `on-device.ts` and `gemini.ts` are the two providers, and `validate.ts` rejects any reply that loses a sentence or a heading.

Reader view doesn't use `SourceBlock`s. It shows `ReaderBlock`s (`src/content/reader-types.ts`), which also carry images, tables and video times. Web pages get theirs from `src/content/extract`, PDFs from `src/pdf/document.ts` (which adds page previews and embedded images to the text blocks from `blocks.ts`), videos from `src/content/video-session.ts`.

## Reading modes

The panel turns them on; both run in the content script, or in the PDF page.

- **On page** (`src/content/page-mode.ts`, `spotlight.ts`, its markup in `spotlight-frame.ts`): outlines the block under the pointer, reads it aloud and dims the rest of the page.
- **Reader view** (`src/content/reader.ts`): a full-window reader drawn over the page, one block at a time or as one scroll. Its parts:

| File | Part |
| --- | --- |
| `reader.ts` | `ReaderView`: builds the parts, selects a block, and passes settings and the panel's messages on |
| `reader-frame.ts` | The frame's markup and the running head |
| `reader-layout.ts` | Where the text sits (beside or under a video), and scrolling to the block being read |
| `reader-voice.ts` | Read aloud: the countdown, the voice, the word or sentence being said, Auto-next |
| `reader-keys.ts` | Escape, the arrow keys, space on a video, and keeping Tab inside |
| `reader-blocks.ts` | Drawing a block: words, tables, images, video times |
| `reader-pleat.ts` | Pleat: folding the parts and sections you aren't reading |
| `reader-rail.ts` | The position rail, part rail and peek cards |
| `reader-points.ts` | Points: a paragraph as bullets, under its text |
| `reader-video.ts` | On a video: marking what is said, reading ahead, the video size switch |
| `reader-sections.ts` | Which section each block belongs to |
| `reader-style.ts` | The stylesheet |

The parts reach `ReaderView` only through small interfaces (`PleatView`, `RailView`, `PointsView`, `FollowView`, `LayoutView`, `VoiceView`, `KeyView`), which list what each needs.

Read-aloud is `src/content/speech.ts`. It speaks a sentence at a time with the Web Speech API and lights the word or sentence being read.

## Settings and storage

| What | Where | Read by |
| --- | --- | --- |
| Reading settings (`src/shared/settings.ts`) | `chrome.storage.local`, one key per setting | Every part; `normalizeSettings` checks each value |
| AI settings and the Gemini key (`src/ai/settings.ts`) | `chrome.storage.local`, key `ai` | The side panel only |
| Split with AI parts, per document | `chrome.storage.session`, key `pleat:<address>` | The side panel; gone when the browser closes |
| An open PDF, to survive a reload (`src/pdf/session.ts`) | IndexedDB, `pleat-pdf-sessions` | The PDF page |

Nothing is sent anywhere except: page text to Google when the user chose a Gemini key, and text to an online voice when the user chose one.

## Rules the code has to keep

- **Chrome 120.** `minimum_chrome_version` is 120, so newer built-ins need a check or a polyfill, as PDF.js has (below). The browser tests simulate Chrome 120.
- **Chrome Web Store review.** The store rejects code it can't read, such as minified third-party bundles. `scripts/check-bundle.mjs` fails the build if webpack or core-js code reaches the package, and `scripts/copy-pdf-assets.mjs` leaves out PDF.js files the store rejects.
- **No new install warnings.** Chrome disables an extension on update until the user accepts a new permission warning. The permissions (`storage`, `activeTab`, `sidePanel`, `tabs`) add none beyond "Read and change all your data on all websites"; site access is optional and asked for when needed. Check a new permission with `chrome.management.getPermissionWarningsByManifest` before adding it.
- **The page is never changed.** Highlights are overlays, CSS classes or attributes that are removed again; extraction reads a copy of the page.
- **Every sentence stays reachable.** Contents must cover every sentence exactly once, from rules or from AI.

## Where to start

| To change… | Look in |
| --- | --- |
| How Contents splits a page | `src/map/rules.ts`, with a real page in `tests/fixtures/pages` |
| What counts as article text in Reader view | `src/content/extract` and `tests/extract.test.ts` |
| The side panel | `src/panel/App.svelte` connects to the tab and holds the state; its parts are `ModeBar`, `ContentsList`, `SplitStatus` and `SplitOffer` (Split with AI, run by `split.svelte.ts`), and `PageState`. Every control (segmented controls, buttons, chips, switches) is styled once, in `panel.css`, and every icon is drawn once, in `icons.ts` (through `Icon.svelte`); wording is in `text.ts` |
| Points and caption punctuation for the page | `src/panel/ai-jobs.ts` |
| Reading settings | `src/shared/settings.ts`, then `src/panel/SettingsPanel.svelte` (the overview, theme and dimming) and its groups `SettingsText`, `SettingsVoice` and `SettingsAi`, which open in place in `SettingsGroup`. Their shared layout (cards, rows) is in `settings.css`; the controls are the panel's own |
| AI prompts or how replies are checked | `src/ai/prompt.ts`, `validate.ts`, `points.ts` |
| YouTube | `src/content/video-session.ts`, `video-captions.ts` (finding and loading the captions), `read-along.ts`, `youtube-strip.ts` |
| PDFs | `src/pdf` |
| A message between the panel and the page | `src/shared/messages.ts`, then both ends: `App.svelte` and `page-session.ts`, `video-session.ts` or `pdf/panel.ts` |

## Why it's built this way

- **Chrome only.** The side panel (`chrome.sidePanel`) and On this device AI (Chrome's Prompt API) are Chrome features: Firefox's sidebar works differently and Safari has none for extensions. One browser means one build, one store review and one set of browser tests. Edge users can install it from the Chrome Web Store, and the Prompt API code checks that the API exists. If other browsers come back, a framework such as WXT, which builds for several and reloads on change, would be worth moving the PDF.js build to.
- **AI runs only in the side panel.** The content script runs in the web page's process, beside code we don't control, and the AI settings include the user's Gemini key; the browser's built-in AI is only available in extension pages anyway. So the content script sends a paragraph to the panel and draws the reply, and imports nothing from `src/ai` except `tooShortForPoints`, a length check. Points and caption punctuation need the panel open. No lint rule enforces this.
- **Contents comes from rules; AI is optional and checked.** Not everyone can run a model: on-device AI needs about 22 GB of free disk and a capable GPU or 16 GB of RAM, and a Gemini key sends the text to Google. A model can also drop or rewrite text, which a reading tool must never do. About half of all pages need no AI: their headings and paragraphs give the rows. For splitting, the model returns only sentence ranges and short names, never text, so `validate.ts` can reject a reply that loses a sentence or a heading. Points, the one place AI writes text, must keep every sentence and number. A bad reply is thrown away, and Pleat Reader works fully with AI off.
- **UI on web pages lives in closed shadow roots.** Each piece of UI drawn on a page has its own host element, marked `data-pleat-ui`, with a closed shadow root: page styles and scripts can't reach in, our styles can't leak out, and extraction skips it. Each view keeps its own reference to its root, since `host.shadowRoot` is `null`; the browser tests replace `attachShadow` before the content script loads, so they can look inside. These views build their DOM directly; Svelte is only in the side panel.
- **PDF.js's modern build, with our own polyfills.** The legacy build bundles core-js inside webpack wrappers, which the Chrome Web Store rejected as obfuscated code. The modern build calls built-ins Chrome 120 lacks, so `src/pdf/polyfills/` provides readable versions (iterator helpers, Set methods, `Map.getOrInsert`, `Math.sumPrecise`, `Promise.try`, Uint8Array base64 and hex, `URL.parse`, `bytes()` and stream async iteration), one file per group, installed only where missing, in the page and the worker before PDF.js loads. `tests/polyfills.test.ts` compares each with Node's built-in, and fails if a PDF.js upgrade needs one they don't cover. A polyfill can go once `minimum_chrome_version` reaches the version that ships its built-in.
