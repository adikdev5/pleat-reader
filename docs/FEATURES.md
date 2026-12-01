# Pleat Reader features

This is the source of truth for what Pleat Reader does. Each feature has an ID, the behavior users can rely on, and the tests that check it.

- Tests declare coverage with a `@feature` comment followed by IDs, placed above a unit test (`tests/*.test.ts`) or a browser-test section (`scripts/browser-check.mjs`).
- `npm run check:features` (part of `npm run check`, `npm run build` and CI) fails when a test names an unknown ID, or a feature has no test and no `Untested:` or `Manual:` note.
- `Untested:` marks a known gap. `Manual:` marks behavior automation cannot check, such as real voices or device installs. Run `npm run check:features -- --report` for the coverage table.

See [Changing a feature](../README.md#changing-a-feature) in the README for how to add or change one.

## Side panel

Pleat Reader runs in Chrome's side panel. There is no popup. Chrome only.

### PANEL-01 Open beside the page
- Clicking the toolbar icon, or pressing **Alt+Shift+P**, opens the side panel beside the current tab.
- Two more shortcuts act in the reading modes: **Alt+Shift+R** reads the outlined block (On page) or the current block (Reader view), and pauses and resumes it; **Alt+Shift+O** shows it as Points. All three can be changed or turned off in `chrome://extensions/shortcuts`.
- The panel follows the active tab in its window: switching tabs, reloading or navigating (including YouTube's in-page navigation) reads the new page.

Manual: the toolbar click and the shortcut open Chrome's real side panel, which automation cannot open; the browser test opens the same panel page in its own window.

### PANEL-02 Contents
- **Contents** lists the page's sections and parts as a numbered two-level list ("1", "1.2"), from the Contents map (MAP-01 to MAP-08). A **Numbers** switch in the Contents heading shows or hides the numbers. It does not track which parts were read: the list is for finding a part, not for progress.
- Rows named by headings show the heading; rows without one show their first sentence, clamped to two lines. AI-named rows carry an **AI** tag.
- The panel has two areas. At the top, apart from the map, a **Reading mode** bar: Off, On page, Reader view (one at a time), and Reading settings. Below it, **Contents**, which holds everything about the map, including Split with AI. A footer stays pinned at the bottom of the panel on every page: **About** (pleatreader.com, in a new tab), **Feedback** (starts an email to support@pleatreader.com, with the version, browser and reading mode at its foot, never the page address) and **Made with ♥ by ADIK** (links to adik.dev).
- On a rough page a callout above the list explains why ("No headings on this page, so these rows are paragraphs." / "Some sections are long…" / "These captions have no punctuation…"), where Split with AI runs, and offers **Split with AI**. On other pages Split with AI is a quiet action at the end of the list.

### PANEL-03 Pages the panel can't read
- Browser stores: **Pleat Reader can't read this page**. Other non-web pages: **Nothing to read here**.
- A page with no answering content script (open before an install or update): **Refresh to start reading** with **Refresh page**.
- No paragraphs found: **No readable text here**. A video without readable captions: **No captions to read**. Each offers **Try again**.
- YouTube pages other than a video (home, search, channels): **Open a video to read along**. They are lists of videos, so they get no Contents.
- Contents never lists what the page hides, such as the search results YouTube keeps in the page after you move on.

### PANEL-04 Reading settings
- The settings button opens **Reading settings**, the settings shared by the reading modes (On page, Reader view, and a video's Read along). They take the place of Contents under the mode bar, and the settings button shows a cross while they're open. Changes apply right away; **‹ Contents** (or the settings button again) goes back to Contents at the same scroll position. It opens on an overview: each group is its own card, named in bold. **Theme** (Light, Dark, Auto) and **Dim the rest of the page** (0–95%) are set right there. **Reading text**, **Read aloud** and **AI** show their current values in their header (for example "Lexend · 24px") and open in place when it's pressed, one at a time: opening one closes the one that was open, and pressing its header again closes it:
  - **Reading text**: Font (Lexend, Atkinson, Literata), Text size 16–40 px with A− / A+, 2 px a step, and **Fade other paragraphs**, off by default. It sets the text of Reader view and Read along, the same in both.
  - **Read aloud**: a switch next to the heading; while it is on, Voice (Automatic picks the best voice for the page's language), Highlight, Speed, Wait before reading and Auto-next paragraph.
  - **AI**: where it runs, and whether to use its parts without asking.
- These live only here; Reader view's **View menu** keeps only Pleat, its layout and images. Escape closes the open group, leaving focus on its header; with none open, it goes back to Contents, with focus on the settings button.
- Changes are saved and reach the page and Reader view immediately.

### PANEL-06 Pleats
- A section with parts starts folded: its row ends in a pill, "5 parts" with a down arrow. The pill is its own button (expanded or collapsed for screen readers) that only folds and unfolds; it does not move the page. Choosing the section's title shows it on the page and unfolds it if folded. Open, the pill says "Fold" and the parts show in a tray under the row. Section numbers are two digits (01, 02…) in bold; a section with parts shows the pill instead of its time or page, and its parts show theirs. Review always shows every suggested part.
- When the page has headings and only some sections run long, the offer to split with AI sits under the list instead of above it.

### PANEL-07 You are here
- The part in view on the page (or being read, or open in Reader view) is "you are here": its row is filled in the accent colour with a "Here" tag and is scrolled into view, and its section unfolds unless you folded it. The open section holding it sits on a darker block. If you fold that section, its own row is filled and tagged instead. This is a location, not progress: nothing records what was read.

### PANEL-08 Pick a part
- Choosing a row scrolls the page to that part and lights it (a section with parts lights its heading and intro); in Reader view the Reader moves to the part's heading or first sentence. Pointing at a row (or focusing it with the keyboard) tints its part on the page.

### PANEL-05 Clean up
- Closing the panel or leaving the page removes everything Pleat Reader drew: highlights, Read on page and its toolbar, Reader view, video cards and page marks.
- Choosing another tab keeps the page as it is: its reading mode, part and Contents are there when the panel comes back, without loading the page or its captions again.

## Read on page

The original page mode, turned on with **On page** in the panel's reading mode bar.

### PAGE-14 A mode you turn on
- The side panel is for finding a part: opening it and picking rows only scrolls to and lights the part. Reading on the page waits for **On page**; **Reader view** opens the Reader instead. The two are exclusive, and both start off whenever the panel connects to a page.
- **Off** in the panel, the toolbar's **Close**, or a second Escape turns it off. The toolbar's **Reader view** switches to Reader view. The block being read or focused moves the panel's "you are here".

### PAGE-01 What can be read
- Paragraphs, headings, list items and plain text containers in the main content are readable blocks.
- Whole cards, arbitrary wrappers and standalone CTAs are not selectable by default.

### PAGE-02 Click to read, click to pause
- Clicking (or tapping) a block reads it immediately.
- Clicking the active block pauses; clicking again resumes the same speech.

### PAGE-03 Click outside to stop
- Clicking outside the active block stops reading and clears the outline. The toolbar stays open.

### PAGE-04 Hover and keyboard focus
- With auto-next off, hovering or keyboard-focusing a block outlines it and shows **Click to read**. Hover does not start speech.
- With read aloud off, hover runs a silent reading highlight.
- With read aloud and auto-next both on, hover does nothing; keyboard focus still outlines its block, so **Alt+Shift+R** can read it.
- Once a voice has started, hover no longer changes the block.
- **Alt+↓** and **Alt+↑** move the outline to the next or previous block (the same blocks Auto-next steps through) and scroll it on screen. With nothing outlined they start from the first (or last) block on screen. While a block is being read aloud, reading moves with the outline; otherwise the block is outlined, ready to read (with read aloud off, it gets the silent highlight). Form fields and editors keep their own Alt+arrow keys.

Untested: needs a mouse-pointer browser test; the browser test runs with touch.

### PAGE-05 Auto-next paragraph
- On by default. When a block finishes, the next visible block in the main content is selected, scrolled to the center, and read after 250 ms.
- Navigation, sidebars, hidden content and footers are skipped. The next block's text is prepared while the current one is read.
- With auto-next off, or at the end of the content, the outline clears.

### PAGE-06 Read a text selection
- Selecting text shows **Read selection** in the toolbar, which reads only the selected words.
- The first selection ever shows a one-time hint.
- With read aloud off, **Read selection** is hidden.

### PAGE-07 Page toolbar
- Bottom toolbar: **Read selection**, **Stop reading** (pause/resume; resuming restarts the block from the beginning), **TTS: On/Off**, **Auto-next**, **Reader view**, and **Close**. Theme, dimming and read-aloud speed are in the side panel's Reading settings.
- A status beside the block shows a spinner while the voice starts and a pause icon when paused.
- When idle, the toolbar shrinks to a round button.

### PAGE-08 Spotlight and word highlight
- The page outside the active block is dimmed toward charcoal, at the strength set in Reading settings.
- The spoken word gets a translucent background and an underline.
- Highlighting uses DOM ranges and never rewrites page text or inline elements.

### PAGE-09 Stop conditions
- Escape stops an active reading; a second Escape turns page mode off.
- Hiding the tab, leaving the window, or navigating away stops reading. With a block's Points open, they stay open and reading pauses instead (click the block, or Alt+Shift+R, to resume).
- If the active block's text changes or it is hidden, reading stops.

Untested: tab hide, window blur and DOM-change stops.

### PAGE-10 Scrolling while reading
- Scrolling by wheel, touch or keyboard keeps a started reading going so long paragraphs can be followed.
- When nothing is being read, scrolling drops a hover outline.

### PAGE-11 Images without text
- Choosing an image with no description shows **Image · No description available** and does not speak.

Untested: no test chooses an image block in page mode.

### PAGE-12 Speech errors
- If speech is not allowed yet, the status says **Click the paragraph to allow speech**. Other voice errors say **Voice unavailable · choose another voice**.

Untested: speech errors are not simulated.

### PAGE-13 Settings changes while reading
- Changing voice, speed, delay or read aloud restarts the active block with the new settings.

Untested: no test changes speech settings mid-block.

## Split with AI

### SPLIT-01 Ask for parts
- **Split with AI** is available on any page with Contents. It is disabled when AI is off.

### SPLIT-02 Working and review
- While working: **Finding parts…** (or the on-device model's download progress), where the text goes, and **Cancel**.
- Review: **Suggested contents** with **Review N suggested parts**, each AI-named row with the part's first sentence quoted and **New** where its range is new; **Use these**, **Keep paragraphs** (or **Keep headings**), and **Next time, use them without asking**. Pointing at a suggested part tints it on the page.

### SPLIT-03 Applied, and back
- Applied parts replace the rows (AI tag on AI names). A small **Paragraphs | AI parts** (or **Headings | AI parts**) switch in Contents moves between them; the choice is remembered for the page.
- With "Use AI parts without asking" on, rough pages are split as they open (never on excluded sites).

### SPLIT-04 AI settings and errors
- **AI**: On this device (with its status: ready, needs a one-time download, downloading, not available), Your Gemini key (key field, link to get one, permission for Google's AI address requested on save, remove), or Off; and **Use AI parts without asking**.
- Failures show **Couldn't split this page** with the reason (bad key, limit, network, timeout, too long, unusable answer, model not ready) and **Try again**, **AI settings**, **Dismiss**, and **Copy details**, which copies every request and answer (including the page text) for a bug report. Contents stay as they were.
- While working, the card shows how far along it is ("Finding parts… 2 of 5").

## Points

Points lays out one paragraph as bullets, one per term or point ("**Spaced practice:** studying in several short sessions…"), so you can tell what each part of it is about. It is a rephrase in the paragraph's own words, not a summary or a rewrite, and the page's text is never changed.

### POINTS-01 Ask for points
- Offered only while AI is on in Reading settings, and only when asked for: nothing is sent until you press **Points**.
- Paragraphs that are already short (one sentence under about 140 letters) get no **Points** tab; the AI would leave them as written anyway.
- **Read on page:** the lit block has a **Points** tab on its outline's top edge, at the right. It opens a card beside the block with **Making points…** (or the on-device model's download progress), then the bullets under **Points** and an **AI** mark that says where they were written. While the card is open the block stays lit: hover, scrolling, going to the side panel or another window or tab don't close it. Only the card's **×**, the tab again, Escape, or clicking another block or outside closes it; a request still running is cancelled. **Copy** puts the points on the clipboard as a bulleted list. The card's header (Points, the AI mark, Copy, ×) stays at the top while long points scroll.
- From the keyboard: focus moving into a paragraph outlines it, and **Alt+Shift+O** opens its points with focus in the card; Escape closes the card and puts focus back where it was.
- **Reader view** (every layout): the current paragraph has a **Points** tab on its top edge. In Scroll layout, where you can read anywhere, the tab goes on the paragraph under the pointer instead (or the one mid-screen, for touch), and opening points there leaves the block being read alone; they stay open until closed. It shows that paragraph's points in a box under its text, which stays as written, marked **AI**; nothing is asked for other paragraphs. The tab again, the box's **×**, Escape, or moving to another block closes them; points already made are kept until Reader view closes. Read aloud always reads the paragraph as written. Headings, list items, tables and images have no tab.
- A paragraph that is already short (one sentence under about 140 letters) stays as written: **This paragraph is already short, so it stays as written.** So does one the AI finds makes a single point: **This paragraph makes one point, so it stays as written.** The note shows where the points would (Alt+Shift+O still asks for a short paragraph, and the note says why). In Reader view, Alt+Shift+O on a heading, image, list or table says **Points shows paragraphs; move to one** in the status.

### POINTS-02 Points keep what the paragraph says
- The request numbers the paragraph's sentences and asks for 2–8 bullets in its language, one idea each (a long sentence that lists or contrasts things becomes several), with the text in the paragraph's own words minus opening linking words ("However", "Nevertheless"), and the sentences it came from. A bullet gets a bold term only when it is about a named term or concept; a finding, cause or step is just its text.
- An answer is used only if every sentence belongs to a bullet, every number in the paragraph appears in the points ("1,200" and "1200" count as the same), no new number appears, and the bullets are neither much shorter (a summary) nor much longer (added facts) than the paragraph. Citations are references, not points: author–year citations in parentheses ("(Bishop & Snowling, 2004; Ramus et al., 2008)"), numbered ones ("[12]") and footnote marks after a sentence (".1") may be left out, and the AI is asked to leave them out; every other number must stay, including a year in the running text ("Bishop (2004) showed"). Bullet marks, bold markers and a term repeated at the start of the text are tidied away.
- When an answer isn't used, the card says why ("it left out 2004, 2008", "no bullet came from sentence 3", "it kept only 40% of the text, like a summary"), and the side panel's console logs it after the request's prompt and raw answer.
- A failed answer is asked once more; after that the paragraph stays as written, with **The AI couldn't make points that keep every sentence and number, so the paragraph stays as written.**

### POINTS-03 Same AI, same privacy
- Points uses the AI chosen in Reading settings → **AI** (On this device or Your Gemini key) through the side panel, with the same time limits and console log as Split with AI. Off hides Points.
- Answers are kept per paragraph while the panel is open, so returning to a paragraph shows its points at once.
- Reasons that hold for every paragraph (AI off, no key, bad key, limit, network, model can't start) are shown where the points would be; the next press asks again.

## Video

### VIDEO-01 Contents from captions
- On a YouTube watch page, Contents comes from the caption track (creator captions first, auto-captions otherwise) with a start time on every row. Choosing a row plays from there.
- The video's own chapters are its rows: the markers on YouTube's player (the creator's first, then YouTube's), otherwise timestamps in the description. Without chapters, the rows are stretches of the transcript between pauses, never headings, and **Split with AI** finds and names chapters.

### VIDEO-02 Pause after each part
- **Pause after each part** (on by default) stops at the end of each part and shows **Part done · next up** with **Continue** and **Replay this part** over the player. A thin segmented strip on the player shows the parts, with the current one highlighted, except when the parts are the video's own chapters, which YouTube's bar already shows.

Untested: needs live YouTube; caption parsing and timing are unit-tested.

### VIDEO-03 Captions YouTube protects
- YouTube answers caption requests only when they carry its player's token, so asking directly usually returns nothing. A small script in YouTube's page passes on a copy of the captions the player receives. If the player hasn't loaded them yet, Pleat Reader turns captions on briefly and puts the button back as it was.

Not tested against live YouTube: YouTube gives no captions to automated browsers. The relay is unit-tested.

Manual: depends on YouTube's current player.

### VIDEO-04 Read along and Reader view
- On a video, the panel's **Reading mode** is **Off**, **Read along** or **Reader view**, switched like a web page's reading modes; **Pause after each part** sits below it. Read along shows the transcript of the part playing under the video, above its title, while the video goes on playing: the part's number and title, then everything said in it as paragraphs, and **Next** with the next part's name and time. Other parts don't show; the transcript moves on with the video.
- What is being said is marked as the video plays: the word with auto-captions, which time every word; the line with creator captions, which time every line. With AI punctuation, words keep their times.
- Like Read on page, the rest of YouTube (header, recommendations, title, description, comments) is dimmed with Reading settings → **Dimming** (0% turns it off), leaving the player and the transcript clear. Clicks still reach the page. Nothing is dimmed in full screen.
- **Reader view** is the Reader, as on a web page (header with the **View menu** and Close, its layouts, pleats, the part rail and **Section done · next up**), with the video at its top: centered under the header, about two fifths of the window high, playing on with YouTube's own controls. **Smaller video** in the header floats it in the top right corner, beside the text, which then takes the window's full height. Its size comes from the room beside the text column (up to 760px, centered in the space left of the video), not from the window's height: up to 720px wide and three fifths of the window high, the column giving way down to 420px so the video gets at least 240px. In a window too narrow for that, the video sits small (a sixth of the window) above the text. Under a video there is no empty space to scroll into after a part's last paragraph. **Larger video** brings it back; the choice is remembered. The transcript is its blocks: each part's heading, then its paragraphs, each with its time above it as a ▶ button that plays the video from there (even the paragraph being said). Everything else on YouTube is hidden and the page takes the reading theme's background; only the Reader's text scrolls. Close, Escape or switching the mode Off brings the page back.
- In Reader view the Reader follows the video: the paragraph being said is the current block (with Pleat on, its part opens), shown at the top of the text right under the video (with its part's heading above it when it is the part's first) rather than centered, and the word or line being said is marked and kept on screen: a paragraph is never taller than the space under the video and scrolls inside to what is being said; in the scroll layout the text scrolls to it, unless you have just scrolled yourself. Moving to a paragraph (its ▶ time, the arrow keys, a pleat line, **Continue**) plays the video from there. Scrolling only moves the text, to read ahead or back: the text is one scroll (a paragraph is never cut off in a box of its own), it stops following for a few seconds after you scroll, and clicking the text selects it rather than moving the video. The play bar drives the video: ◀ ▶ move a paragraph back or forward and play the video from there (their tips say so), the middle button plays or pauses it, and its status shows the video's time and length ("7:10 / 20:53 · Playing"). Space plays and pauses the video too. Read aloud is off, as the video has its own voice, and **Points** isn't offered: the header has only the **View menu** (layouts only: a transcript has no images) and Close.
- In Read along the paragraph being said is lit and kept in view. Scrolling the transcript by hand stops it following for a few seconds, to read ahead or back at your own pace. Each paragraph starts with its time as a ▶ button; pressing it plays from there.
- The transcript is tidied: sound tags ("[Music]", "(applause)"), music notes, speaker marks (">>") and lines repeated by rolling captions are dropped. Words in languages written without spaces (Japanese, Chinese, Thai) are joined without them. Creator captions break into paragraphs where the speaker paused; auto-captions, which come as short phrases, are gathered into paragraphs. Every sentence shows once.
- Auto-captions have no punctuation. With AI on, the part playing gets it, a paragraph at a time from the one being said: the AI adds only punctuation and capitals, and its answer is kept only when every letter and digit is unchanged and in order; otherwise it asks once more, then leaves the paragraph as captioned. The transcript's header says "Punctuation by AI". It never starts the on-device model's download.
- YouTube's keyboard shortcuts don't act while Read along's transcript has focus, so arrow keys and space scroll it.

Reader view's layout, following and clicks were checked on live YouTube with a sample transcript; captions loading through the extension needs a signed-in browser. Paragraphs, tidying, the punctuation check and the Reader's video mode are unit-tested.

## Reader view

The original Reader, opened with **Reader view** in the panel (web pages) or in `pdf.html` (PDFs).

### READER-01 Content extraction
- Reader view takes a snapshot of the visible main content when it opens and shows it as centered blocks.
- It reuses the browser's own reader-mode content when present, uses Readability for articles, and falls back to `main` and then `body`.
- Navigation, promotions and duplicate list containers are omitted. Nested lists and table cells keep their text without duplicates.
- Tables are shown as the page shows them: the caption, header rows, row and column spans, the page's column alignment, and superscripts, subscripts, bold, italics and line breaks inside cells (only these survive; no page markup or styles). Page-sized text, whole words, horizontal rules as published tables use, sideways scrolling when wide, and never a scroll box inside the block.

### READER-02 Images
- Article images stay in reading order with useful alternative text, including lazy, responsive and `<picture>` sources and a lead photo outside the prose. Related-story images are excluded.
- On CNBC, photos loaded on scroll are recovered from the page's hydration data by caption.
- **Show images** (View menu, not on video) hides webpage images and PDF page previews. On by default; saved across sessions.

### READER-03 Navigation
- Previous / Next buttons, scroll, Arrow Up/Down, Page Up/Down, Home and End move between blocks, and keyboard focus follows the active block.
- A horizontal swipe navigates on touch.

### READER-04 Playback
- **Read block / Pause / Resume** controls speech for the active block. Tapping the active block pauses or resumes.
- Scrolling to another block keeps a pause: the new block waits, paused, until **Read block**.
- Auto-next continues to the next block after playback.
- The pill has the same quick switches as the On page toolbar: **TTS** (speaker; muted when off, for silent reading) and **Auto-next** (shown while read aloud is on). Neither shows on a video.
- With read aloud off, navigation still works, the play button hides and auto-next waits.
- Reader view in a hidden tab and the PDF reader start paused, so the first playback is a tap.

### READER-05 Layout
- **View** (the **View menu**, a header button with a book icon and the view in use, "Pleat · Blocks ▾"; screen readers hear "View: Pleat, Blocks") sets two separate things:
  - **Pleat** (a checkbox, on by default) is the structure: one section open, its parts folded (READER-10). Off, nothing folds.
  - **Read** is how you move through what is shown: **Blocks** (default; one block at a time, the block being read centred and tinted) or **Scroll** (free scrolling, like a page).
- Pleat works with either layout: Pleat · Blocks steps block by block inside the open part; Pleat · Scroll scrolls freely through the open part, with the same pleat lines, part marker and **Section done** card. Both are this Reader, with the same blocks, width, pill and View menu.
- Other blocks fade only when **Fade other paragraphs** is on in Reading settings (its strength follows Dim the rest of the page). Off, every block stays full strength; the block being read keeps its tint, and in Scroll the voice cue and the word being said mark it. The block being read never fades; in Scroll, the paragraph under the pointer is lit too.
- A saved Pleat layout from before Pleat was its own switch opens as Pleat · Blocks.
- In the PDF reader with the side panel open, Pleat folds by the panel's Contents as on web pages. Without the panel, Pleat keeps only the section being read open: every other section folds to its heading, a pleat line saying how many paragraphs it folds ("5 ¶ folded").

### READER-06 View menu and typography
- **Font** (Reading text in the side panel's Reading settings): **Lexend** (default), **Atkinson** (Atkinson Hyperlegible Next, which keeps look-alike letters and numbers distinct), or **Literata** (a serif made for long reading on screens). All three are bundled. Lexend keeps its wider letter and word spacing; the other two use their own. Each choice is shown in its own font so they can be compared before picking. Headers, controls and other labels stay in Lexend.
- A non-default font is added to the page only once chosen, and each of its files (Latin, Latin Extended, italic) downloads only when the text needs it.
- The **View menu** has only Reader view's own settings: Pleat, the two layouts and Show images (where the page has images). Text size (**16–40 px**, default 24), font, fading of other paragraphs, theme, read aloud and dimming are set in the side panel's Reading settings.

Untested: only font rendering (all three fonts) and Show images are browser-tested; the other panel controls are not.

### READER-07 Position rail
- In the PDF reader without the side panel, documents with two or more blocks show a rail of marks along the side. With the panel open (web pages, and PDFs), Reader view has no rail: Contents is its map. Documents with more than 48 blocks show only section headings, or evenly spaced marks if there are too few headings.
- Arrow keys preview a block in a card, and Enter jumps to it. The rail is hidden on narrow screens.

### READER-08 Close
- **Close** closes Reader view and turns Pleat Reader off.
- Escape first closes an open preview card or the View menu (returning focus to its button), then closes Reader view.

### READER-10 Pleat on web pages
- On by default, with either layout (READER-05). It is the original Reader (READER-01 to READER-08), folded by the panel's Contents: the section being read shows its heading, its intro and the part being read (a section with no intro of its own opens its first part, so its heading is never shown alone); each of its other parts folds into a zigzag pleat line labelled with the part's name ("2.1 Semantic priming"). Other sections, and text before the first one such as the page title, don't show at all; the panel, Next or the arrow keys open them. After the open section's last block, a card says **Section done · next up** with the next section's name and a **Continue** button that opens it, as at the end of a video's part (VIDEO-02). Section numbers follow the Numbers switch in Contents.
- The header is a running head: the page title in small type, and under it the section being read ("2 Causes"), numbered as in Contents, in every layout and width. Each has its own line, so a long title doesn't cut the section short. Before the first section the page title stands alone. In the PDF reader without the panel, the rail's label names the section and the header shows only the page title.
- Headings in the text carry their Contents number ("2.2 Dyslexia in adults") when Numbers is on, as the folded parts beside them do, so the part being read is placed in its section. A heading already numbered in the text keeps its own. The number is shown only, not read aloud.
- Choosing a pleat line, or a row in the panel, opens that part and folds the one left behind. Moving on with Next or the arrow keys unfolds the next part. The panel's "you are here" follows the block being read.
- Left of the text, a small marker shows where you are in the open part: one tick per block shown (the section's heading and intro, and the open part, with a gap where a folded part sits between them), the current one lit, and **¶ 2 of 5**. Clicking a tick goes to that block. It shows position only; blocks already read look the same as the rest. Hidden on narrow windows.
- Auto-next and scrolling (wheel or swipe) stay in the open part: at a fold they stop with **End of this part**, and the next part stays folded until you choose it (a pleat line, Next, the arrow keys, or the panel).
- It opens at the part in view on the page. While Reader view is open the page behind doesn't scroll, so only the reader's scroll bar shows.
- When the panel switches to AI parts (or back), the folds follow the new parts.

### READER-09 Reader view delay
- In Reader view, reading waits **0.5–3 s** (default 1.2 s) after moving to a block, default 1.2 s (**Wait before reading** in Reading settings).
- Page mode starts on click and does not use this delay.

## Speech

Speech uses the browser's `speechSynthesis`. It has no audio cache, prefetch or download-progress API, so cloud voices may regenerate audio on replay and cannot show download progress. Cloud voices may send text to their provider.

### SPEECH-01 Voice selection
- Automatic: prefer the content language, then names or URIs with Natural, Neural, Network, Premium or Enhanced. A saved voice override replaces this.
- Some voices send no word timing, and a voice's name can't always say so. Chrome's network Google voices are known to send none. For any other voice, reading learns it: a sentence of three or more words spoken without a word event marks the voice as having no word timing, and one with word events clears that. What is learned is saved for every page and the side panel. Voices without word timing stay in the automatic ranking, and the voice list marks them "no word timing".

### SPEECH-02 Speed
- **0.5×–2.0×**, default 1.0×. Speed applies to speech and scales estimated word timing.

### SPEECH-03 Word timing
- Real word-boundary events drive the highlight when the voice provides them; otherwise timing is estimated, and real events replace estimates as soon as they arrive.
- Text is spoken a sentence at a time (long sentences split at a comma, under 220 characters). Each sentence's start puts estimated timing back on the voice, the estimate waits on a sentence's last word until the voice finishes it, and pauses at commas and sentence ends are allowed for. Each sentence's real length teaches the estimate the voice's pace for the rest of the page.
- Callbacks after cancellation are ignored.

### SPEECH-08 Highlight by word or sentence
- The side panel's **Highlight** choice is Word by word or Sentence, each with an icon. Sentence marks the sentence (or slice of a long one) being spoken as one continuous band, spaces and punctuation included, from the moment the voice starts it, in page mode, selection reading and Reader view.
- Until the reader picks one, it is automatic: Sentence for a voice with no word timing (chosen or Automatic's pick) and Word by word for the rest. A voice learned to have none switches to Sentence from the next sentence on. A pick is saved and kept for every voice.
- With a voice that has no word timing and Word by word in use, a warning under the voice list says the highlight is estimated and can drift, and suggests Sentence or another voice.
- Changing it while reading restarts the current block, as changing the voice does.

### SPEECH-04 Pause, resume and cancel
- Pause and resume continue the same utterance without speaking it again.
- Moving quickly between blocks cancels immediately, and only the final block is spoken.

### SPEECH-05 Prepared text cache
- Prepared text and word positions are cached in memory (up to 32 entries) and invalidated by DOM changes. This is not an audio cache.

### SPEECH-06 Text segmentation
- Sentences are grouped across inline formatting without replacing links or their listeners. Editable and executable content is skipped, and invalid language tags are tolerated.

### SPEECH-07 Real voices
- Real voices, latency and audio output in Chrome/Edge with installed voices.

Manual: speech is simulated in automated tests.

## Settings and themes

### SET-01 Saved settings are validated
- Settings live in `chrome.storage.local`. Missing values get defaults, invalid colors and out-of-range numbers are normalized, and older saved settings are migrated.

### THEME-01 Theme
- **Auto** (follows the system), **Light** or **Dark**, chosen only in the side panel's Reading settings. Shared by the side panel, the Read on page toolbar, Reader view and Read along. A saved Custom theme (removed) falls back to Auto.

### THEME-02 One icon for light and dark mode
- The extension icon is the mark in terracotta `#CA7151` on a transparent background, between the light and dark theme accents. It keeps at least 3:1 contrast on Chrome's light and dark toolbars and side panel header. Chrome shows the fixed manifest icon in the side panel header, so the icon cannot switch with the mode.

Manual: check the toolbar icon and the side panel header in Chrome's light and dark mode.

## PDF

### PDF-01 Read the current PDF tab
- On a PDF tab, the side panel shows **Read this PDF in Pleat Reader**. It requests site access if needed and opens the PDF in a new Pleat Reader reader tab with no second file selection.
- Local `file://` PDFs need **Allow access to file URLs** in Chromium.

### PDF-02 Open a file or URL
- The PDF page also accepts a file or a URL. URL access is limited to the chosen origin, and executable or credential-bearing URLs are rejected. Authenticated URLs are fetched with browser credentials.

### PDF-03 Text and headings
- Wrapped lines are joined and paragraphs split at larger gaps, without inserting spaces inside words split across text items. Long prose is split at sentence boundaries.
- Headings are short lines larger than the body text size, or lines that match a bookmark, even in body-size type set close to their text. A bookmark matches only on the page it points at (or the page after), so a title that repeats ("Overview" in every chapter) takes the right bookmark each time. Large text that reads like a sentence is not a heading.
- The body size and heading levels are judged across the whole document. With bookmarks, their depth gives each heading its level; a single top bookmark that holds the rest names the document and is skipped. Without bookmarks, text sizes rank the levels; a size used only once (a cover title) takes the next smaller common level. A large line repeated on most pages is a running header, not a heading.

### PDF-04 Images and page previews
- Embedded images are shown with alternative text, and pages with illustrations, scans or drawn diagrams get page previews.
- The reader has no "Page N" lines between pages: the text runs on, and its sections are the PDF's headings. Contents shows each row's page (PDF-08).
- Image-only pages show a notice that they have no selectable text. Images cannot be read aloud without text recognition.

### PDF-05 Errors
- Invalid files show **Invalid PDF**. PDFs without text show **No readable text**.

### PDF-06 Limits and passwords
- Documents are limited to 50 MB and 1,000 pages. Password-protected PDFs ask for the password, and loading can be canceled. Blank pages are skipped with a notice.

Untested: passwords, cancel and the size and page limits. Skipped blank pages are unit-tested.

### PDF-07 Refresh recovery
- Refreshing a Pleat Reader PDF tab restores its last document, including uploaded files. Each tab keeps its own document.
- A document saved by version 0.3 or earlier loses its "Page N" lines when restored; their page numbers go to the text after them, for Contents.
- Extracted text is kept in IndexedDB for up to 24 hours. Passwords are never saved. If storage is blocked, the reader says refresh recovery is unavailable.

Untested: 24-hour expiry and blocked storage.

### PDF-08 Contents on a Pleat Reader PDF tab
- On the PDF reader's own tab, the side panel shows the PDF's Contents: sections and parts from its bookmarks (or, without them, its headings, then paragraphs), each row with the page it starts on. Long PDFs keep every bookmarked part; sections fold in the panel. Images and notes in the reader are not rows.
- Reading mode is **Off** or **Reader view** (there is no On page). Off closes the reader to the tab's file chooser; choosing a row opens the reader at that part. "You are here", Pleat's folds, Split with AI and Points work as on web pages.
- Before a file is chosen the panel says **Choose a PDF to read**; while one loads, **Reading the PDF…**. Opening another PDF on the tab replaces the Contents and drops the last one's AI parts.
- Without the side panel, the reader shows its own rail (READER-07); it goes while the panel is open and returns when the panel closes or moves to another tab.

### PDF-09 Older Chrome support
- PDF.js runs on Chrome 120+ through readable polyfills for newer built-ins, installed only where missing. The bundle must not contain webpack or core-js code (Chrome Web Store requirement).

## Touch (PDF reader)

### TOUCH-01 Taps and drags
- A short tap activates once and suppresses the duplicate browser click. Drags do not click, long presses are left for text selection, and toolbar gestures are ignored.

### TOUCH-02 Swipe navigation
- A deliberate horizontal swipe navigates Reader view. Multitouch cancels, and pinch zoom stays native.

### TOUCH-03 Mobile layout
- Controls wrap to fit narrow screens and respect bottom safe areas. The active block stays above the footer.

## Contents map

The rules and optional AI behind the side panel's Contents. Code: `src/map` (rules) and `src/ai` (AI).

### MAP-01 Sentences up front
- Every sentence of the document is numbered before anything is shown. A heading is always one sentence.
- Sentences are split with `Intl.Segmenter` in each block's own language, so text without spaces (Japanese, Chinese, Thai) splits correctly. Invalid language tags fall back to English.
- A single capital initial or common abbreviation ("D. John Sauer", "Alphabet Inc.") does not end a sentence.

### MAP-02 Sections and parts from headings
- An `<h1>` near the top names the document and is not a row; repeated copies of it are ignored too.
- The shallowest remaining heading level makes sections and the next level makes parts. Deeper headings are read as text.
- A section keeps its own intro: the sentences between its heading and its first part.
- Short lines with no ending punctuation, followed by longer paragraphs, count as headings when a page has at least two and no real headings (bold subheads). Datelines and bylines before the first paragraph never do.
- A one-line preamble joins the first section; a long stretch before the first heading gets paragraph rows. Lists are never split.

### MAP-03 Pages with no headings
- Up to 8 paragraphs get one row each. More paragraphs are grouped into 3–8 rows: the opening paragraph first (news puts key facts first), then splits at the paragraph edges where vocabulary changes most. A single wall of a paragraph is split between sentences.
- Rows are named by their first sentence, word for word, passing over datelines and URLs. Rules never generate words.
- PDF rows carry their page number (PDF-08).

### MAP-04 Fits the panel
- At most 25 rows. Over budget, the widest section's parts become intro text; sections always stay. PDFs have no budget: their bookmarked parts stay, folded in the panel.

### MAP-05 Every sentence reachable
- Rows cover every sentence exactly once: no gaps, no overlaps, two levels at most. The same check rejects bad AI output.

### MAP-06 Rough map
- A map is rough when a page of 8+ sentences has no headings, or has a stretch of more than 15 sentences with no heading inside. The panel uses this to offer Split with AI.
- Text with almost no punctuation, like auto-generated captions, is rough as `no-punctuation`: its sentences can't be found until transcript cleanup (Phase 2) restores them.

### MAP-07 Non-English pages
- Per-block languages are kept on mixed-language pages; vocabulary comparison uses `Intl.Segmenter` words with NFKC normalization, so it works without spaces.

### MAP-08 Real page types
- Real, freely licensed pages (news, press release, speech, how-to, FAQ, blog, research paper, encyclopedia, technical docs and a video caption track) keep a reviewed outline and per-page expectations in `tests/fixtures/pages`.

### AI-01 On-device availability
- On-device AI (Chrome's Prompt API) is feature-detected and checked for the page's language. Missing API or unsupported language reports unavailable.

### AI-02 One chosen AI
- Settings offer **On this device** (default), **Your Gemini key**, or **Off**. Only the chosen one runs; there is no fallback chain.
- Excluded sites (webmail, Google Docs and Drive, Notion, SharePoint, intranet and private-network hosts) start on an editable list.

### AI-03 Validation and fallback
- AI replies must cover every sentence, keep two levels and fit the panel. Otherwise the current list stays. AI-written names are marked as generated, and rows whose range is new are marked new.

### AI-04 Requests, long pages and errors
- Requests number every sentence (long sentences cut to their opening words) and ask for names of 6 words or fewer in the page's language, with a JSON schema.
- On a page with headings, only the stretches with no heading inside that run longer than 15 sentences are sent, one request each; if there are none, the panel says every section is already short. A page without headings is sent whole, in pieces cut at row edges when it is too long.
- On-device AI starts once per split and each request uses a fresh copy; each request has its own time limit (90 s on device, 45 s for Gemini).
- Every request is logged to the side panel's console (right-click the panel, Inspect) with its prompt, the raw answer and how long it took.
- A reply's ranges are repaired: only where each part starts and its name are used, so gaps and overlaps don't throw it away.
- Cancel, timeout, a bad Gemini key, rate limits, network errors and unusable replies are reported without changing the list.

### AI-05 When AI runs
- **Split with AI** runs on any page. Automatic runs happen only with "Use AI parts without asking" on, on rough pages, and never on excluded sites or to start a model download.

### AI-06 Author headings kept
- AI may add parts inside long sections, but every heading still starts a row under its own name, taken from the page, never from the model.

## Limits

- Page reading covers main-frame HTML. Browser-internal pages, extension stores, iframe and shadow-DOM text, and unusual top-layer CSS layouts are out of scope.
- Reader extraction and PDF reading order for complex columns and tables are heuristic. PDF tables keep their look in page previews but are not rebuilt as HTML tables.
