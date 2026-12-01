# Pleat Reader

A Chrome extension that folds any article, YouTube video or PDF into parts. It opens in the side panel, shows the shape of the page first, and lets you read or listen to one part at a time.

![The side panel lists a page's parts beside the article, with one part highlighted on the page](docs/images/side-panel.png)

Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/pleat-reader/mlecicchmjehofohaebbjimgiebncile). Website: [pleatreader.com](https://pleatreader.com).

## Why

I made Pleat Reader because I struggle with walls of text. A long page with no breaks, and I lose my place, then lose interest. So I built the reader I needed: it shows me the shape of a page first, and lets me take it one part at a time.

It is for anyone who stalls when information arrives as one long, unstructured stream and has to learn from it anyway: people with ADHD, dyslexia or autism, people with brain fog or burnout, anyone overloaded by dense material. No diagnosis needed; the trigger is the situation. It is made for learning material (articles, docs, textbooks, lectures), not fiction.

What it holds to:

1. **Map before content.** The whole structure is visible before the first sentence.
2. **One thing lit at a time.**
3. **Never replace the source.** Rows point at the original text. The only generated words are AI part names and Points, always marked AI, with the original one press away.
4. **No prompt box.** Contents appears on its own; nobody has to know what to ask.
5. **Nothing hidden.** Every sentence is reachable from exactly one row, and the code checks it.
6. **One gesture to get in.** A click or a hotkey; no setup screens.
7. **Private and calm.** No login, ads or streaks. AI that sends text elsewhere is opt-in and labeled.

The research behind it: advance organizers (Ausubel), a framework before the details; the transient information effect (Sweller), speech is harder to process than text you can look back at; and the signaling principle (Mayer), cues that mark structure reduce load.

## What it does

- **Contents for any page.** Sections and parts appear in the side panel, from the page's headings. Pages without headings get rows from their paragraphs.
- **Videos in chapters.** YouTube captions become timed parts you can read along with, word by word.
- **PDFs** open in the extension's own reader, with the same Contents.
- **Two reading modes.** On page highlights one part of the original page; Reader view shows one section and folds the rest.
- **Read aloud**, with the sentence and word lit as they are spoken.
- **Optional AI.** Split with AI names the parts of a page that has no headings. Points lays a dense paragraph out as bullets. AI runs on the device (Chrome's built-in model), with your own Gemini key, or not at all.
- **No account, no ads, no tracking.**

Click the toolbar icon or press **Alt+Shift+P** to open the side panel. In a reading mode, **Alt+Shift+R** reads the outlined block and **Alt+Shift+O** shows it as Points. **Alt+↓** and **Alt+↑** move the outline between blocks. Change the first three in `chrome://extensions/shortcuts`. For local `file://` PDFs, turn on **Allow access to file URLs** in the extension's details.

[docs/FEATURES.md](docs/FEATURES.md) describes every feature. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) maps the code: its parts, how they talk, where to start, and why some choices were made.

## Issues

Bug reports and ideas are welcome as issues. Pull requests are not accepted: Pleat Reader has a single maintainer, who writes and releases all of its code. To change it for yourself, fork it; the license allows that, and the rest of this README explains how the code is built and checked.

- **Bugs:** the page address helps most, above all when Contents looks wrong on a page. Don't paste text from private pages.
- **Ideas:** say what you were reading and what got in the way. An idea is judged first by whether it makes reading calmer and clearer.
- **Security problems:** don't open an issue. See [SECURITY.md](SECURITY.md).

Be kind in issues and comments; rude or abusive ones are deleted. To report one, email hello@adik.dev.

## How it is built

TypeScript, Svelte 5 and Vite, as a Manifest V3 extension for Chrome 120 and later. Three runtime dependencies: [Svelte](https://svelte.dev), [Readability](https://github.com/mozilla/readability) and [PDF.js](https://github.com/mozilla/pdf.js).

- **The spec is linked to the tests.** Each feature in `docs/FEATURES.md` has an ID. Tests name the IDs they cover, and the build fails when a feature has neither a test nor a written reason for the gap (`npm run check:features`).
- **Contents needs no AI.** `src/map` builds it from headings, paragraphs and vocabulary shifts, and checks that every sentence belongs to exactly one row.
- **AI replies are checked, not trusted.** A proposed split must cover every sentence and keep every heading, or it is dropped (`src/ai/validate.ts`). Points must keep every sentence and every number, or the paragraph stays as written.
- **The parser is tested on real pages.** `tests/fixtures/pages` holds freely licensed news, government, research and encyclopedia pages and two caption tracks, each with reviewed expectations. Sources and licenses are in its [SOURCES.md](tests/fixtures/pages/SOURCES.md).
- **Browser tests drive the built extension** in Chromium: the side panel, both reading modes, Split with AI and the PDF reader.
- **Readable polyfills for PDF.js.** The Chrome Web Store rejected PDF.js's legacy build as obfuscated code, so the modern build ships with polyfills anyone can read ([why](docs/ARCHITECTURE.md#why-its-built-this-way)).

## Development

Requires Node.js 22 and npm.

```sh
npm install
npx playwright install chromium   # once, for the browser tests
npm run dev                       # builds dist, then rebuilds it on every change
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `dist`. After a change, reload the extension there and refresh the page; the side panel offers **Refresh page** when a page's content script is out of date. `npm run dev` skips the type checks; your editor shows those as you type, and the checks below run them all.

The repository recommends editor extensions in `.vscode/extensions.json`: ESLint, Prettier and Svelte. With them, your editor shows the same problems CI reports while you type.

### Checks

```sh
npm run format         # Prettier rewrites the files
npm run lint           # ESLint with TypeScript, Svelte, SonarJS and the layout rules
npm run lint:dead-code # Knip: unused files, exports and dependencies
npm test               # unit tests (Vitest and jsdom)
npm run build          # version sync, feature coverage, svelte-check, tsc, build, bundle check
npm run test:browser   # browser tests with the built extension
```

The [CI workflow](.github/workflows/ci.yml) runs all of them on every pull request, and a release is not published unless all of them pass.

- `npm run test:browser` starts an isolated Chromium profile with the built `dist`, or the one `CHROMIUM_PATH` points at. It opens the side panel in its own window, since automation cannot open Chrome's real one. It also removes newer built-ins from the PDF page and worker to imitate Chrome 120, then checks that PDFs still open. Permission prompts and speech output are simulated, so real voices still need a check by hand. Screenshots are saved under `test-results`.
- `npm run lint:dead-code` runs Knip twice: once with the tests, and once on the shipped code alone. The second run fails on code in `src` that only tests use, because a test of it would vouch for a feature that nothing ships, and on a package the shipped code imports that is not in `dependencies`. If a test needs a helper the extension uses internally, export it with `/** @internal Exported for tests. */`. Code that only tests need belongs in `tests/helpers`.
- `npm run check:features -- --report` prints test coverage per feature.
- On Windows, if every test file fails with "Cannot read properties of undefined (reading 'config')", your terminal's folder starts with a lower-case drive letter (`c:\`), and Vitest loads twice. Run `cd C:\path\to\pleat-reader` with an upper-case letter and try again.

### Changing a feature

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) shows where to start for each kind of change, and why some choices were made; a change that undoes one should say why. Every user-visible behavior is described in [docs/FEATURES.md](docs/FEATURES.md) and linked to the tests that check it, and a change keeps the three in step:

1. **Update the spec first.** Add or edit the feature in `docs/FEATURES.md`: a `### AREA-NN Title` heading, then the behavior as short, testable statements. A new feature takes the next free number in its area. Never reuse a removed ID.
2. **Write or update tests.** Put `// @feature AREA-NN` above each unit test (`tests/*.test.ts`) or browser-test section (`scripts/browser-check.mjs`) that checks the feature.
   - Logic that runs in jsdom (extraction, speech, settings, Reader view) gets a unit test.
   - Anything that needs the real extension (side panel, messaging, permissions, PDF worker, touch, layout) gets a browser-test section.
   - If a behavior truly cannot be automated yet, add `Untested: reason` or `Manual: what to check` under the feature instead. These show up as known gaps.
3. **Implement**, then run the checks and fix what they report.

To remove a feature, delete its section from `docs/FEATURES.md` and remove its `@feature` markers with the tests. `check:features` fails if a test still names a removed ID.

`src/map` is tested on real pages. To add one, run `node scripts/save-page.mjs <url> <name>`, review its outline in `tests/fixtures/pages/__maps__/`, and add the source and license to `tests/fixtures/pages/SOURCES.md`. Only freely licensed pages can be committed; others go in `tests/fixtures/pages-local/`, which Git ignores.

### Code rules

Code should stay easy to read for the next person. ESLint with the SonarJS rules checks that, in TypeScript and Svelte alike, and every rule is an error:

| Rule | Limit (in `src`) |
| --- | --- |
| `sonarjs/cognitive-complexity` | 15 per function |
| `sonarjs/max-lines-per-function` | 100 lines of code |
| `sonarjs/max-lines` | 600 lines of code per file |
| `sonarjs/regex-complexity`, `sonarjs/super-linear-regex` | no complex regular expressions, none that can backtrack badly |

All the code meets them, with no exceptions recorded, so `npm run lint` fails on any problem; in a pull request, CI marks each one on its line. If a change goes over a limit, split the function or the file into smaller named parts. Don't silence the rule: an `eslint-disable` comment is only for a rule that is wrong in that place, with the reason after `--`, as in the existing ones. A change that turns on a new rule fixes everything it finds.

Prettier formats everything it covers (`.prettierrc.json`). Comments say why, not what. Names are whole words.

### Layout

Every file reads in the same order, so you know where to look.

A TypeScript file:

1. A comment saying what the file is for.
2. Imports: packages, then `../` folders, then `./` files, each in alphabetical order, and styles last. The names in braces are in alphabetical order too, and a module is imported once (`import { a, type B } from './c'`).
3. Types.
4. Constants. A type made from a constant (`keyof typeof PALETTES`) sits under it.
5. State: the `let` variables.
6. Functions and classes: the exported one first, then its helpers in the order it uses them. One-line helpers (`const words = …`) can sit above it.
7. Code that runs when the file loads (listeners, the first read of settings).

A class: public fields, private fields, the constructor, public methods, private methods. A handler written as an arrow function (`private scrolled = () => {…}`) is a method.

A Svelte component's `<script>`:

1. The comment, then imports, as above.
2. `interface Props` and `$props()`.
3. Constants.
4. State: `$state`, then plain variables.
5. `$derived` values.
6. Functions.
7. `$effect` and `onMount`.

A function, class, method or interface that spans lines has a blank line before and after it.

A constant that is fixed when it is written (a number, text, a regular expression, or a table of them) is named in `UPPER_CASE`: `MAX_ROWS`, `PALETTES`. A value made when the code runs (an element, a cache, a class instance, anything that depends on the browser) is named in `camelCase`: `cache`, `aiName`.

ESLint checks all of this except the order helpers come in. `npm run lint:fix` sorts the imports (`eslint-plugin-simple-import-sort`) and adds the blank lines. The order of a file's parts, the blank lines, the names of constants and the opening comment are this repository's own rules, in `scripts/eslint-layout.mjs`. Tests and scripts keep only the import order: each reads as one sequence.

### Releasing

`package.json` holds the version. To ship changes, bump it on a branch and merge it:

```sh
npm run bump:patch  # fixes: x.y.z -> x.y.(z+1)
npm run bump:minor  # features: x.y.z -> x.(y+1).0
npm run bump:major  # breaking changes: x.y.z -> (x+1).0.0
```

Each command runs the tests and checks, copies the version into `package-lock.json`, the manifest and the panel/content handshake (`src/shared/protocol.ts`), and commits those files as `release: vX.Y.Z`. It does not tag or push.

When a bump reaches `main`, the [Release workflow](.github/workflows/release.yml) runs the CI checks, builds, tags the commit and publishes a GitHub Release with `pleat-reader-chrome-vX.Y.Z.zip`. Pushing a `v*` tag that matches `package.json` does the same, as a fallback. To build the ZIP locally, run `npm run build && npm run package:release`; it is written to `releases/`. Uploading it to the Chrome Web Store is done by hand.

## License

Copyright (C) 2026 ADIK LLC.

Pleat Reader is free software: you can redistribute it and modify it under the terms of the [GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License or (at your option) any later version. It comes with no warranty. If you distribute a modified version, you must share its source under the same license.

The Pleat Reader name and logo are not covered by the license; please use your own for a fork.

Bundled and vendored work keeps its own license:

- Svelte: MIT License
- Lexend, Atkinson Hyperlegible Next and Literata fonts: SIL Open Font License, in `public/fonts/`
- [Readability](https://github.com/mozilla/readability) and [PDF.js](https://github.com/mozilla/pdf.js): Apache License 2.0
- Test pages and caption tracks: as listed in [tests/fixtures/pages/SOURCES.md](tests/fixtures/pages/SOURCES.md)
