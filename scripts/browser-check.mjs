import { chromium, expect } from '@playwright/test';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

/** A PDF file of these objects, numbered from 1; the first is the catalog. */
function pdfFile(objects) {
  let output = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output);
}
const streamObject = stream => `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
function pdf(text, picture = false) {
  const stream = `${text ? `BT /F1 18 Tf 72 720 Td (${text}) Tj ET` : ''}${picture ? ' q 120 0 0 120 72 480 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID FF000000FF000000FFFFFFFF> EI Q' : ''}`;
  return pdfFile([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    streamObject(stream),
  ]);
}
/**
 * Two pages, each a heading in body-size type and its text, with a bookmark for each heading. Each page
 * has 30 paragraphs, so the reader's rail is the compact one long documents get.
 */
function bookmarkedPdf() {
  const filler = Array.from({ length: 29 }, (_, i) => ` 0 -24 Td (Note ${i + 1} on this page.) Tj`).join('');
  const page = (heading, text) =>
    streamObject(`BT /F1 12 Tf 72 740 Td (${heading}) Tj 0 -24 Td (${text}) Tj${filler} ET`);
  const pageObject = contents =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ${contents} 0 R >>`;
  return pdfFile([
    '<< /Type /Catalog /Pages 2 0 R /Outlines 7 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    pageObject(6),
    pageObject(10),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    page('Getting started', 'Install the tool. Then run it once to check that it works.'),
    '<< /Type /Outlines /First 8 0 R /Last 9 0 R /Count 2 >>',
    '<< /Title (Getting started) /Parent 7 0 R /Next 9 0 R /Dest [3 0 R /XYZ 0 792 0] >>',
    '<< /Title (Advanced use) /Parent 7 0 R /Prev 8 0 R /Dest [4 0 R /XYZ 0 792 0] >>',
    page('Advanced use', 'Plugins extend the tool. Each one adds a command.'),
  ]);
}
const server = createServer((request, response) => {
  if (request.url === '/sample.pdf') {
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Access-Control-Allow-Origin', request.headers.origin || '*');
    response.setHeader('Access-Control-Allow-Credentials', 'true');
    response.end(pdf('Automatically opened from the current PDF tab.'));
    return;
  }
  if (request.url.startsWith('/fixture/')) {
    const name = request.url.slice('/fixture/'.length);
    if (/^[\w-]+\.html$/.test(name)) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      readFile(resolve('tests/fixtures/pages', name)).then(
        body => response.end(body),
        () => {
          response.statusCode = 404;
          response.end();
        },
      );
      return;
    }
  }
  response.setHeader('Content-Type', 'text/html');
  response.end(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reading test</title></head><body style="margin:24px;font:20px/1.7 sans-serif"><main><p id="first">Tap this paragraph to read. Tap it again to pause and resume the same speech.</p><img alt="A four-color diagram" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22120%22 height=%2260%22%3E%3Crect width=%22120%22 height=%2260%22 fill=%22red%22/%3E%3C/svg%3E"><p id="second">Another paragraph follows with enough text to check navigation.</p><div style="height:1500px"></div></main></body></html>',
  );
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
await mkdir('test-results', { recursive: true });
const profile = await mkdtemp(resolve('test-results/profile-'));
const extension = resolve('dist');
/** Starts Chromium with the extension. If it can't start, its profile is removed. */
const launch = (profile, extension) =>
  chromium
    .launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      // Optional override for machines whose Chromium differs from Playwright's pinned build.
      ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      // The debugging port lets the real side panel be reached: Playwright doesn't list it as a page otherwise.
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--remote-debugging-port=0'],
    })
    .catch(async error => {
      await rm(profile, { recursive: true, force: true });
      throw error;
    });
const context = await launch(profile, extension);
try {
  await context.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      return attach.call(this, { ...init, mode: 'open' });
    };
    window.__speech = { starts: 0, pauses: 0, resumes: 0, cancels: 0 };
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [],
        addEventListener() {},
        removeEventListener() {},
        speak(utterance) {
          window.__speech.starts++;
          utterance.onstart?.({});
        },
        pause() {
          window.__speech.pauses++;
        },
        resume() {
          window.__speech.resumes++;
        },
        cancel() {
          window.__speech.cancels++;
        },
      },
    });
  });
  // Browser permission dialogs are outside this harness. Test the flow after consent.
  await context.addInitScript(() => {
    if (location.protocol === 'chrome-extension:') {
      chrome.permissions.contains = async () => true;
      chrome.permissions.request = async () => true;
    }
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const pdfPage = await context.newPage();
  const errors = [];
  pdfPage.on('pageerror', error => errors.push(error.message));
  // @feature PDF-02 PDF-05 READER-04 READER-06 TOUCH-03
  await pdfPage.goto(`chrome-extension://${id}/pdf.html`);
  await pdfPage.evaluate(() => document.fonts.ready);
  expect(await pdfPage.evaluate(() => document.fonts.check('500 16px Lexend'))).toBe(true);
  const fontSession = await context.newCDPSession(pdfPage);
  await fontSession.send('DOM.enable');
  await fontSession.send('CSS.enable');
  const { root } = await fontSession.send('DOM.getDocument');
  const { nodeId } = await fontSession.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'h1' });
  const { fonts } = await fontSession.send('CSS.getPlatformFontsForNode', { nodeId });
  expect(fonts.some(font => font.isCustomFont && font.familyName.includes('Lexend'))).toBe(true);
  await pdfPage.screenshot({ path: 'test-results/pdf-open-mobile.png', fullPage: true });
  await openPdf(pdfPage, 'sample.pdf', pdf('A PDF paragraph ready for reading.'));
  await expect(pdfPage.locator('.reader')).toBeVisible();
  await expect(pdfPage.locator('.block').last()).toContainText('A PDF paragraph ready for reading.');
  await pdfPage.reload();
  await expect(pdfPage.locator('.reader')).toBeVisible();
  await expect(pdfPage.locator('.block').last()).toContainText('A PDF paragraph ready for reading.');
  await expect(pdfPage.locator('.brand strong')).toHaveText('Pleat Reader');
  await expect(pdfPage.locator('.play')).toHaveText('Read block');
  // The text starts the reader: no "Page 1" line before it.
  await expect(pdfPage.locator('.block.active')).toContainText('A PDF paragraph');
  await pdfPage.screenshot({ path: 'test-results/pdf-reader-mobile.png', fullPage: true });
  const geometry = await pdfPage.locator('.stage').evaluate(stage => ({
    bottom: stage.getBoundingClientRect().bottom,
    footerTop: stage.getRootNode().querySelector('footer').getBoundingClientRect().top,
  }));
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.footerTop + 1);
  await pdfPage.locator('.close').click();
  await openPdf(pdfPage, 'scan.pdf', pdf(''));
  await expect(pdfPage.locator('#status')).toContainText('No readable text');
  await openPdf(pdfPage, 'bad.pdf', Buffer.from('invalid'));
  await expect(pdfPage.locator('#status')).toContainText('Invalid PDF');
  expect(errors).toEqual([]);

  // @feature PDF-04 READER-02
  const illustrated = await context.newPage();
  await illustrated.goto(`chrome-extension://${id}/pdf.html`);
  await openPdf(illustrated, 'illustrated.pdf', pdf('Caption beside a picture.', true));
  await expect(illustrated.locator('.block img')).toBeVisible();
  await expect(illustrated.locator('.stage')).toContainText('Caption beside a picture.');
  await expect(illustrated.locator('.block img')).toHaveAttribute('alt', 'Embedded image 1 on PDF page 1');
  // No "Page N" line between pages: the text runs on.
  await expect(illustrated.locator('.stage')).not.toContainText('Page 1');
  await expect(illustrated.locator('.stage')).not.toContainText('Image 1 on page 1');
  await illustrated.locator('.block img').evaluate(async img => {
    await img.decode();
  });
  expect(await illustrated.locator('.block img').evaluate(img => [img.naturalWidth, img.naturalHeight])).toEqual([
    2, 2,
  ]);
  await illustrated.screenshot({ path: 'test-results/pdf-illustrated-mobile.png', fullPage: true });
  // Show images lives in Reader view's View menu.
  await illustrated.locator('.view-button').click();
  await expect(illustrated.locator('#reader-settings .reader-images')).toBeVisible();
  await illustrated.locator('.reader-images').uncheck();
  await expect(illustrated.locator('.block img')).toBeHidden();
  await illustrated.reload();
  await expect(illustrated.locator('.stage')).not.toContainText('Image 1 on page 1');
  await expect(illustrated.locator('.block img')).toBeHidden();
  await illustrated.locator('.view-button').click();
  await expect(illustrated.locator('.reader-images')).not.toBeChecked();
  await illustrated.locator('.reader-images').check();
  await expect(illustrated.locator('.block img')).toBeVisible();
  await illustrated.locator('.block img').evaluate(async img => {
    await img.decode();
  });
  // @feature READER-06
  // The font is chosen in the side panel's Reading settings (stored, as the panel saves it). A chosen font's
  // faces load only when text uses them, so a loaded face means Chrome drew the block with it.
  await expect(illustrated.locator('#reader-settings .font')).toHaveCount(0);
  for (const [font, family] of [
    ['literata', 'PleatLiterata'],
    ['atkinson', 'PleatAtkinson'],
  ]) {
    await worker.evaluate(readerFont => chrome.storage.local.set({ readerFont }), font);
    await expect
      .poll(() =>
        illustrated
          .locator('.block')
          .first()
          .evaluate(block => getComputedStyle(block).fontFamily),
      )
      .toContain(family);
    await illustrated.waitForFunction(
      name => [...document.fonts].some(face => face.family === name && face.status === 'loaded'),
      family,
    );
    await illustrated.screenshot({ path: `test-results/reader-font-${font}.png` });
  }
  await worker.evaluate(() => chrome.storage.local.set({ readerFont: 'lexend' }));
  await illustrated.locator('.close').click();
  await openPdf(illustrated, 'image-only.pdf', pdf('', true));
  await expect(illustrated.locator('.block img')).toBeVisible();
  await expect(illustrated.locator('#status')).toContainText('without selectable text');

  // @feature READER-04 TOUCH-01
  // Exercise real touch events in the extension page's Reader view.
  await openPdf(pdfPage, 'sample.pdf', pdf('A PDF paragraph ready for reading.'));
  await expect(pdfPage.locator('.reader')).toBeVisible();
  await pdfPage.bringToFront();
  const session = await context.newCDPSession(pdfPage);
  async function swipe(x1, y1, x2, y2) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
    for (let i = 1; i <= 6; i++)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x1 + ((x2 - x1) * i) / 6, y: y1 + ((y2 - y1) * i) / 6 }],
      });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await swipe(300, 350, 80, 355);
  await expect(pdfPage.locator('.block.active')).toContainText('A PDF paragraph');
  await pdfPage.locator('.block.active').tap();
  await expect(pdfPage.locator('.play')).toHaveText('Resume');
  await pdfPage.locator('.block.active').tap();
  await expect(pdfPage.locator('.play')).toHaveText('Pause');
  await swipe(200, 420, 200, 220);
  await expect(pdfPage.locator('.play')).toHaveText('Read block');

  // The side panel is a page of its own. Tests open it in a separate window (so activating the
  // article tab doesn't count as switching tabs) and point it at a tab through the address.
  const port = server.address().port;
  await context.addInitScript(() => {
    if (location.protocol !== 'chrome-extension:' || !location.pathname.endsWith('/sidepanel.html') || !location.hash)
      return;
    const options = new URLSearchParams(location.hash.slice(1));
    chrome.tabs.query = async () => [{ id: Number(options.get('tab')), url: options.get('url') }];
    if (options.get('ai') === 'device') {
      // A stand-in for Chrome's on-device model: a part every three sentences, headings keep their names;
      // for Points, a bullet per sentence named by its first two words.
      window.LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
          inputQuota: 1e6,
          measureInputUsage: async () => 1,
          destroy() {},
          prompt: async text => {
            if (text.includes('Lay it out as')) {
              const points = [...text.split('Sentences:')[1].matchAll(/^\[(\d+)\] (.*)$/gm)].map(match => ({
                term: match[2].split(/\s+/).slice(0, 2).join(' '),
                text: match[2],
                sentences: [Number(match[1])],
              }));
              return JSON.stringify({ points });
            }
            const orders = [...text.split('Sentences:')[1].matchAll(/^\[(\d+)\]/gm)].map(match => Number(match[1]));
            const fixed = new Map(
              [...text.matchAll(/^FIXED \[(\d+)\]\s*"(.*)"$/gm)].map(match => [Number(match[1]), match[2]]),
            );
            const parts = [];
            for (let i = 0; i < orders.length; i += 3)
              parts.push({
                from: orders[i],
                to: orders[Math.min(i + 2, orders.length - 1)],
                title: fixed.get(orders[i]) ?? `Topic at ${orders[i]}`,
              });
            return JSON.stringify({ parts });
          },
        }),
      };
    }
  });
  async function openPanel(tab, options = {}) {
    const address = `chrome-extension://${id}/sidepanel.html#${new URLSearchParams({ tab: String(tab.id), url: tab.url, ...options })}`;
    const opened = context.waitForEvent('page', page =>
      page.url().startsWith(`chrome-extension://${id}/sidepanel.html`),
    );
    await worker.evaluate(url => chrome.windows.create({ url, type: 'popup', width: 360, height: 820 }), address);
    const panel = await opened;
    await panel.waitForLoadState();
    return panel;
  }
  /** Opens a page and makes its content script's shadow roots inspectable and its speech observable. */
  async function openArticle(path) {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto(`http://127.0.0.1:${port}${path}`);
    await page.bringToFront();
    const cdp = await context.newCDPSession(page);
    const worlds = [];
    cdp.on('Runtime.executionContextCreated', event => worlds.push(event.context));
    await cdp.send('Runtime.enable');
    const isolated = worlds.find(world => world.name === id || world.origin === `chrome-extension://${id}`);
    if (!isolated) throw new Error('Extension content-script test context not found.');
    await cdp.send('Runtime.evaluate', {
      contextId: isolated.id,
      expression: `
      { const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function(init) { return attach.call(this, { ...init, mode: 'open' }); };
        window.__speech = { starts: 0 };
        Object.assign(window.speechSynthesis, { getVoices: () => [], speak: utterance => { window.__speech.starts++; window.__speech.last = utterance; utterance.onstart?.({}); }, pause() {}, resume() {}, cancel() {} });
      }`,
    });
    const tabId = await worker.evaluate(
      async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id,
    );
    const speech = () =>
      cdp
        .send('Runtime.evaluate', { contextId: isolated.id, expression: 'window.__speech.starts', returnByValue: true })
        .then(reply => reply.result.value);
    /** The voice finishes what it is saying. */
    const endUtterance = () =>
      cdp.send('Runtime.evaluate', {
        contextId: isolated.id,
        expression:
          '{ const utterance = window.__speech.last; window.__speech.last = undefined; utterance?.onend?.({}); }',
      });
    return { page, tab: { id: tabId, url: page.url() }, speech, endUtterance };
  }

  // @feature PANEL-01 PANEL-02 PANEL-08
  // The panel shows Contents for the article beside it; picking a row lights that part on the page.
  const article = await openArticle('/fixture/wikipedia-spacing-effect.html');
  const panel = await openPanel(article.tab);
  const rows = panel.locator('nav .row');
  await expect(rows.first()).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Contents' })).toBeVisible();
  await expect(rows.filter({ hasText: 'Semantic priming' })).toContainText('2.1');
  await expect(panel.getByText(/Some sections are long/)).toBeVisible();
  await panel.screenshot({ path: 'test-results/panel-contents.png' });
  // @feature PANEL-06
  // Sections start folded: their parts are hidden behind the fold pill, which only unfolds them.
  const causes = panel.getByRole('button', { name: 'Causes', exact: true });
  const fold = panel.getByRole('button', { name: '5 parts in Causes' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(rows.filter({ hasText: 'Semantic priming' })).toBeHidden();
  await expect(fold).toHaveText('5 parts');
  await fold.click();
  await expect(panel.getByRole('button', { name: 'Fold Causes' })).toHaveAttribute('aria-expanded', 'true');
  await expect(rows.filter({ hasText: 'Semantic priming' })).toBeVisible();
  await expect(causes).not.toHaveAttribute('aria-current', 'location');
  await rows.filter({ hasText: 'Semantic priming' }).click();
  // @feature PANEL-07
  // "You are here" follows the picked part, and the section holding it stays unfolded.
  await expect(rows.filter({ hasText: 'Semantic priming' })).toHaveAttribute('aria-current', 'location');
  await panel.screenshot({ path: 'test-results/panel-here.png' });
  await expect(rows.filter({ hasText: 'Semantic priming' })).toHaveAttribute('aria-current', 'location');
  await expect(article.page.locator('[data-pleat-on]').first()).toContainText('Semantic priming');
  // Finding a part draws nothing else: reading waits for a reading mode.
  const toolbar = article.page.getByRole('toolbar', { name: 'Page reading controls' });
  await expect(toolbar).toHaveCount(0);
  await article.page.screenshot({ path: 'test-results/onpage-part.png' });

  // @feature PAGE-14 PAGE-07
  // On page turns on the original page mode, with its toolbar.
  const onPage = panel.getByRole('button', { name: 'On page', exact: true });
  await onPage.click();
  await expect(onPage).toHaveAttribute('aria-pressed', 'true');
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole('switch', { name: 'Text to speech', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(toolbar.getByRole('switch', { name: 'Auto-next paragraph' })).toBeVisible();

  // @feature PAGE-01 PAGE-02 PAGE-08
  // Clicking a paragraph reads it inside the spotlight; clicking it again pauses, then resumes.
  const status = article.page.locator('.reading-status');
  const clicked = article.page.locator('p[data-pleat-b]').nth(5);
  await clicked.scrollIntoViewIfNeeded();
  const started = await article.speech();
  await clicked.click();
  await expect(status).toContainText('Reading');
  expect(await article.speech()).toBeGreaterThan(started);
  await expect(article.page.locator('.outline')).toBeVisible();
  await article.page.screenshot({ path: 'test-results/onpage-spotlight.png' });
  await clicked.click();
  await expect(status).toContainText('Paused');
  await clicked.click();
  await expect(status).toContainText('Reading');
  // @feature PAGE-10
  // Scrolling keeps a started reading going.
  await article.page.mouse.wheel(0, 200);
  await expect(status).toContainText('Reading');

  // @feature PAGE-05
  // Auto-next: when a block ends, the next one is read.
  const finished = await article.speech();
  await article.endUtterance();
  await expect.poll(() => article.speech()).toBeGreaterThan(finished);

  // @feature PAGE-09 PAGE-03
  // Escape stops reading, a second Escape turns On page off; clicking outside the block also stops.
  await article.page.keyboard.press('Escape');
  await expect(status).toBeHidden();
  await expect(toolbar).toBeVisible();
  await article.page.keyboard.press('Escape');
  await expect(toolbar).toHaveCount(0);
  await expect(onPage).toHaveAttribute('aria-pressed', 'false');
  await onPage.click();
  await clicked.click();
  await expect(status).toContainText('Reading');
  await article.page.mouse.click(1090, 790);
  await expect(status).toBeHidden();
  await expect(toolbar).toBeVisible();

  // @feature PAGE-06
  // Selected text gets Read selection in the toolbar, which reads only the selection.
  await article.page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelectorAll('p[data-pleat-b]')[5]);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await toolbar.getByRole('button', { name: 'Read selection' }).click();
  await expect(status).toContainText(/Starting voice|Reading/);
  await article.page.keyboard.press('Escape');

  // @feature READER-10
  // Reader view opens with Pleat on: the original Reader, folded by the panel's Contents. The part
  // picked is open in its section; the section's other parts and the other sections fold into pleat lines.
  await rows.filter({ hasText: 'Encoding variability' }).click();
  await panel.getByRole('button', { name: 'Reader view' }).click();
  await expect(panel.getByRole('button', { name: 'Reader view' })).toHaveAttribute('aria-pressed', 'true');
  await expect(toolbar).toHaveCount(0);
  const reader = article.page.getByRole('dialog', { name: 'Pleat Reader reader view' });
  await expect(reader.locator('.block.active')).toContainText('Encoding variability');
  await expect(reader.locator('.block.heading:visible', { hasText: 'Causes' })).toBeVisible();
  await expect(reader.getByRole('button', { name: /^Folded part: 2\.1 Semantic priming/ })).toBeVisible();
  await expect(reader.locator('.block', { hasText: 'Semantic priming' }).first()).toBeHidden();
  // The header names the section being read, numbered as in Contents.
  await expect(reader.locator('header .section-name')).toHaveAttribute('title', '2 Causes');
  await expect(reader.locator('header .section-name')).toBeVisible();
  // Same blocks as the original Reader. The other blocks stay full strength unless Fade other paragraphs is on.
  const encodingBody = reader.locator('.block:not(.heading):visible').first();
  await expect.poll(() => encodingBody.evaluate(element => Number(getComputedStyle(element).opacity))).toBe(1);
  await worker.evaluate(() => chrome.storage.local.set({ fadeOthers: true }));
  await expect.poll(() => encodingBody.evaluate(element => Number(getComputedStyle(element).opacity))).toBeLessThan(1);
  await expect
    .poll(() => reader.locator('.block.active').evaluate(element => Number(getComputedStyle(element).opacity)))
    .toBe(1);
  await worker.evaluate(() => chrome.storage.local.remove('fadeOthers'));
  await expect.poll(() => encodingBody.evaluate(element => Number(getComputedStyle(element).opacity))).toBe(1);
  const pleatWidth = await reader.locator('.block.active').evaluate(element => element.getBoundingClientRect().width);
  // One scroll bar: the page behind the reader doesn't scroll.
  expect(await article.page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  await article.page.screenshot({ path: 'test-results/reader-pleat.png' });
  // The View menu: its button names the view in use and lists Pleat, the layouts and Show images.
  // Theme, reading text, read aloud and dimming are shared, in the side panel only.
  await reader.getByRole('button', { name: 'View: Pleat, Blocks' }).click();
  const readerSettings = reader.getByRole('region', { name: 'View' });
  await expect(readerSettings.getByRole('checkbox', { name: /^Pleat/ })).toBeChecked();
  await expect(readerSettings.getByRole('radio', { name: /^Blocks/ })).toBeChecked();
  await expect(readerSettings.getByRole('checkbox', { name: 'Show images' })).toBeVisible();
  await expect(readerSettings.getByRole('switch')).toHaveCount(0);
  await expect(readerSettings.getByRole('button')).toHaveCount(0);
  await article.page.screenshot({ path: 'test-results/reader-view-settings.png' });
  await article.page.keyboard.press('Escape');
  await expect(readerSettings).toBeHidden();
  // A pleat line opens its part; the one left behind folds, and the panel follows.
  await reader.getByRole('button', { name: /^Folded part: 2\.3/ }).click();
  await expect(reader.locator('.block.active')).toContainText('Study-phase retrieval theory');
  await expect(reader.getByRole('button', { name: /^Folded part: 2\.2 Encoding variability/ })).toBeVisible();
  await expect(rows.filter({ hasText: 'Study-phase retrieval theory' })).toHaveAttribute('aria-current', 'location');
  // Next moves block by block, as in the original Reader.
  await reader.getByRole('group', { name: 'Playback' }).getByRole('button', { name: 'Next' }).click();
  await expect(reader.locator('.block.active')).not.toContainText('Study-phase retrieval theory');
  await expect(rows.filter({ hasText: 'Study-phase retrieval theory' })).toHaveAttribute('aria-current', 'location');
  // Hovering the part rail peeks at a paragraph beside it without moving there.
  const activeText = await reader.locator('.block.active').textContent();
  const partTick = reader.locator('.part-tick:not(.heading):not([aria-current])').first();
  await partTick.hover();
  const peek = reader.locator('.peek');
  await expect(peek).toBeVisible();
  await expect(peek.locator('.peek-meta')).toHaveText(/^¶ \d+ of \d+$/);
  const [tickBox, peekBox] = [await partTick.boundingBox(), await peek.boundingBox()];
  expect(peekBox.x).toBeGreaterThan(tickBox.x + tickBox.width);
  expect(await reader.locator('.block.active').textContent()).toBe(activeText);
  await article.page.screenshot({ path: 'test-results/reader-pleat-peek.png' });
  await reader.locator('.block.active').hover();
  await expect(peek).toBeHidden();

  // @feature READER-01 READER-03 READER-05
  // Pleat combines with Scroll: the same folds, read as one free scroll.
  await reader.getByRole('button', { name: 'View: Pleat, Blocks' }).click();
  await reader.getByRole('radio', { name: /^Scroll/ }).check();
  await expect(reader.getByRole('button', { name: 'View: Pleat, Scroll' })).toBeVisible();
  await expect(reader.getByRole('button', { name: /^Folded part: 2\.2 Encoding variability/ })).toBeVisible();
  await expect(reader.locator('.block', { hasText: 'Semantic priming' }).first()).toBeHidden();
  await article.page.screenshot({ path: 'test-results/reader-pleat-scroll.png' });
  // With Pleat off, nothing folds; picking a row moves the Reader to that part, and the panel follows it.
  await reader.getByRole('radio', { name: /^Blocks/ }).check();
  await reader.getByRole('checkbox', { name: /^Pleat/ }).uncheck();
  await expect(reader.getByRole('button', { name: 'View: Blocks' })).toBeVisible();
  await article.page.keyboard.press('Escape');
  await expect(reader.locator('.fold')).toHaveCount(0);
  await expect(reader.locator('.block', { hasText: 'Semantic priming' }).first()).toBeAttached();
  await rows.filter({ hasText: 'Study-phase retrieval theory' }).click();
  await expect(reader.locator('.block.active')).toContainText('Study-phase retrieval theory');
  await expect(rows.filter({ hasText: 'Study-phase retrieval theory' })).toHaveAttribute('aria-current', 'location');
  expect(await reader.locator('.block.active').evaluate(element => element.getBoundingClientRect().width)).toBe(
    pleatWidth,
  );
  await article.page.screenshot({ path: 'test-results/reader-view.png' });
  await reader.locator('.next').click();
  await expect(rows.filter({ hasText: 'Study-phase retrieval theory' })).toHaveAttribute('aria-current', 'location');
  await panel.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(reader).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await article.page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  await worker.evaluate(() => chrome.storage.local.remove(['readerLayout', 'readerFold']));

  // @feature PANEL-07
  // Scrolling the page moves "you are here", unfolding the section it reaches.
  await article.page.waitForTimeout(1100);
  await article.page.evaluate(() =>
    [...document.querySelectorAll('h2, h3')]
      .find(heading => heading.textContent.includes('Lag effect'))
      .scrollIntoView(),
  );
  await expect(rows.filter({ hasText: 'Lag effect' })).toHaveAttribute('aria-current', 'location');
  await expect(rows.filter({ hasText: 'Lag effect' })).toBeVisible();

  // @feature PANEL-04 THEME-01
  // The Numbers switch in the Contents heading hides the row badges.
  await panel.getByRole('switch', { name: 'Numbers' }).click();
  await expect(rows.first().locator('.badge')).toHaveCount(0);
  await panel.getByRole('switch', { name: 'Numbers' }).click();
  await expect(rows.first().locator('.badge')).toHaveCount(1);

  // Reading settings: theme, read aloud, voice, auto-next and dimming are saved.
  await panel.getByRole('button', { name: 'Reading settings' }).click();
  const settingsPanel = panel.getByRole('region', { name: 'Reading settings' });
  await panel.screenshot({ path: 'test-results/panel-settings.png' });
  await settingsPanel.getByRole('button', { name: 'Dark' }).click();
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('theme')).theme)).toBe('dark');
  await expect(panel.locator('html')).toHaveAttribute('data-pleat-theme', 'dark');
  const stored = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);
  // Each group shows its current values in its header and opens in place, one at a time.
  const textGroup = settingsPanel.getByRole('button', { name: /^Reading text/ });
  const voiceGroup = settingsPanel.getByRole('button', { name: /^Read aloud/ });
  await textGroup.click();
  await expect(textGroup).toHaveAttribute('aria-expanded', 'true');
  await panel.screenshot({ path: 'test-results/settings-text.png', animations: 'disabled' });
  // Text size steps 2 px at a time.
  await settingsPanel.getByRole('button', { name: 'Increase text size' }).click();
  await expect.poll(() => stored('fontSize')).toBe(26);
  await settingsPanel.getByRole('button', { name: 'Decrease text size' }).click();
  await expect.poll(() => stored('fontSize')).toBe(24);
  // Fading other paragraphs is a preference, off until chosen.
  await expect(settingsPanel.getByRole('switch', { name: 'Fade other paragraphs' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await settingsPanel.getByRole('switch', { name: 'Fade other paragraphs' }).click();
  await expect.poll(() => stored('fadeOthers')).toBe(true);
  await settingsPanel.getByRole('switch', { name: 'Fade other paragraphs' }).click();
  await expect.poll(() => stored('fadeOthers')).toBe(false);
  // Escape closes the open group rather than settings, and leaves focus on its header.
  await panel.keyboard.press('Escape');
  await expect(textGroup).toHaveAttribute('aria-expanded', 'false');
  await expect(textGroup).toBeFocused();
  await expect(settingsPanel).toBeVisible();
  // Opening another group closes the one that was open.
  await textGroup.click();
  await voiceGroup.click();
  await expect(voiceGroup).toHaveAttribute('aria-expanded', 'true');
  await expect(textGroup).toHaveAttribute('aria-expanded', 'false');
  await expect(settingsPanel.getByRole('switch', { name: 'Fade other paragraphs' })).toHaveCount(0);
  await settingsPanel.getByRole('switch', { name: 'Read aloud' }).click();
  await expect.poll(() => stored('ttsEnabled')).toBe(false);
  // Off, its options are hidden rather than greyed out.
  await expect(settingsPanel.getByLabel('Voice')).toHaveCount(0);
  await settingsPanel.getByRole('switch', { name: 'Read aloud' }).click();
  await expect(settingsPanel.getByLabel('Voice')).toBeEnabled();
  await settingsPanel.getByRole('switch', { name: 'Auto-next paragraph' }).click();
  await expect.poll(() => stored('autoAdvance')).toBe(false);
  await settingsPanel.getByRole('switch', { name: 'Auto-next paragraph' }).click();
  await panel.screenshot({ path: 'test-results/settings-voice.png', animations: 'disabled' });
  // Its header closes it again.
  await voiceGroup.click();
  await expect(voiceGroup).toHaveAttribute('aria-expanded', 'false');
  // The AI group says whether this computer can run the on-device model.
  const aiGroup = settingsPanel.getByRole('button', { name: /^AI/ });
  await aiGroup.click();
  await expect(aiGroup).toHaveAttribute('aria-expanded', 'true');
  await expect(settingsPanel.getByText('Free and private. Needs a recent Chrome.')).toHaveCount(0);
  await panel.screenshot({ path: 'test-results/settings-ai.png', animations: 'disabled' });
  await aiGroup.click();
  await expect(aiGroup).toHaveAttribute('aria-expanded', 'false');
  await settingsPanel.getByRole('slider', { name: /Dim the rest of the page/ }).fill('50');
  await expect.poll(() => stored('dimOpacity')).toBe(0.5);
  await settingsPanel.getByRole('slider', { name: /Dim the rest of the page/ }).fill('80');
  await settingsPanel.getByRole('button', { name: 'Auto', exact: true }).click();
  await panel.keyboard.press('Escape');
  await expect(settingsPanel).toHaveCount(0);
  // Settings take the place of Contents; Contents, the way back, brings the rows back and focus to the settings button.
  await panel.getByRole('button', { name: 'Reading settings' }).click();
  await expect(panel.getByRole('heading', { name: 'Contents' })).toBeHidden();
  await settingsPanel.getByText('Theme').click();
  await expect(settingsPanel).toBeVisible();
  await settingsPanel.getByRole('button', { name: 'Contents' }).click();
  await expect(settingsPanel).toHaveCount(0);
  await expect(panel.getByRole('heading', { name: 'Contents' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Reading settings' })).toBeFocused();

  // @feature PANEL-05
  // Closing the panel removes everything Pleat Reader drew on the page.
  await onPage.click();
  await expect(toolbar).toBeVisible();
  await panel.close();
  await expect(article.page.locator('[data-pleat-on]')).toHaveCount(0);
  await expect(toolbar).toHaveCount(0);

  // @feature SPLIT-01 SPLIT-02 SPLIT-03
  // A page with no headings: Split with AI proposes named parts for review; Use these applies them; Use paragraphs goes back.
  const news = await openArticle('/fixture/news-headless-2.html');
  const newsPanel = await openPanel(news.tab, { ai: 'device' });
  await expect(newsPanel.getByText(/No headings on this page, so these rows are paragraphs/)).toBeVisible();
  await newsPanel.getByRole('button', { name: 'Split with AI' }).click();
  await expect(newsPanel.getByText(/^Review \d+ suggested parts$/)).toBeVisible();
  await expect(newsPanel.getByRole('heading', { name: 'Suggested contents' })).toBeVisible();
  await expect(newsPanel.locator('nav .row').first()).toContainText('Topic at 0');
  await newsPanel.screenshot({ path: 'test-results/split-review.png' });
  await newsPanel.getByRole('button', { name: 'Use these' }).click();
  await expect(newsPanel.locator('nav .row .ai-tag').first()).toBeVisible();
  await newsPanel.screenshot({ path: 'test-results/split-applied.png' });
  await newsPanel.locator('nav .row').nth(1).click();
  await expect(newsPanel.locator('nav .row').nth(1)).toHaveAttribute('aria-current', 'location');
  await newsPanel.getByRole('button', { name: 'Paragraphs', exact: true }).click();
  await expect(newsPanel.locator('nav .row .ai-tag')).toHaveCount(0);
  await expect(newsPanel.getByRole('button', { name: 'AI parts', exact: true })).toBeVisible();
  await newsPanel.close();

  // @feature POINTS-01
  // Points: the lit block's Points tab shows it as bullets in a card marked AI, the page's text unchanged;
  // in Reader view, Points shows the current block as bullets and pressing it again brings the text back.
  const pointsArticle = await openArticle('/fixture/news-headless-2.html');
  const pointsPanel = await openPanel(pointsArticle.tab, { ai: 'device' });
  await expect(pointsPanel.locator('nav .row').first()).toBeVisible();
  await pointsPanel.getByRole('button', { name: 'On page', exact: true }).click();
  // Two sentences, so a bullet for each.
  const long = pointsArticle.page.locator('p[data-pleat-b]').filter({ hasText: 'Last Wednesday, the nation' }).first();
  const longText = await long.textContent();
  await long.scrollIntoViewIfNeeded();
  await long.click();
  const pointsTab = pointsArticle.page.getByRole('button', { name: 'Points', exact: true });
  await pointsTab.click();
  const pointsCard = pointsArticle.page.getByRole('region', { name: 'Points for this paragraph' });
  await expect(pointsCard.locator('li').nth(1)).toBeVisible();
  await expect(pointsCard.locator('.ai-tag')).toHaveText('AI');
  await expect(long).toHaveText(longText);
  await pointsArticle.page.screenshot({ path: 'test-results/points-onpage.png' });
  await pointsArticle.page.keyboard.press('Escape');
  await expect(pointsCard).toBeHidden();
  await pointsPanel.getByRole('button', { name: 'Reader view' }).click();
  const pointsReader = pointsArticle.page.getByRole('dialog', { name: 'Pleat Reader reader view' });
  const readerPoints = pointsReader.getByRole('button', { name: 'Points', exact: true });
  await expect(readerPoints).toBeVisible();
  await pointsReader
    .locator('.block', { hasText: longText.trim().slice(0, 40) })
    .first()
    .click();
  await readerPoints.click();
  // The tab shows and hides the Points box it controls, so it reports expanded, not pressed.
  await expect(readerPoints).toHaveAttribute('aria-expanded', 'true');
  await expect(pointsReader.locator('.block.active .points li').nth(1)).toBeVisible();
  await expect(pointsReader.locator('.block.active .ai-tag')).toHaveText('AI');
  // The block has finished lighting up.
  await pointsArticle.page.waitForTimeout(400);
  await pointsArticle.page.screenshot({ path: 'test-results/points-reader.png' });
  await readerPoints.click();
  await expect(readerPoints).toHaveAttribute('aria-expanded', 'false');
  await expect(pointsReader.locator('.block.active .points')).toHaveCount(0);
  await expect(pointsReader.locator('.block.active')).toContainText(longText.trim().slice(0, 40));
  // @feature PANEL-01
  // Reloading the page reconnects the panel: the reading modes still turn on.
  await pointsArticle.page.reload();
  await expect(pointsReader).toHaveCount(0);
  await pointsPanel.getByRole('button', { name: 'On page', exact: true }).click();
  await expect(pointsPanel.getByRole('button', { name: 'On page', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The reload dropped this harness's open-shadow-root patch, so look for the toolbar's host instead.
  await expect(pointsArticle.page.locator('[data-pleat-ui]').first()).toBeAttached();
  await pointsPanel.close();

  // @feature SPLIT-04 POINTS-03
  // With AI turned off, Split with AI is unavailable and the panel says how to turn it on.
  await worker.evaluate(async () =>
    chrome.storage.local.set({ ai: { provider: 'off', geminiKey: '', autoApply: false, excludedSites: [] } }),
  );
  await worker.evaluate(async () => chrome.storage.session.clear());
  const offPanel = await openPanel(news.tab);
  await expect(offPanel.getByRole('button', { name: 'Split with AI' })).toBeDisabled();
  await expect(offPanel.getByText(/Turn on AI in Reading settings/)).toBeVisible();
  // Points is hidden too.
  await offPanel.getByRole('button', { name: 'On page', exact: true }).click();
  await news.page.locator('p[data-pleat-b]').first().click();
  await expect(news.page.getByRole('toolbar', { name: 'Page reading controls' })).toBeVisible();
  await expect(news.page.getByRole('button', { name: 'Points', exact: true })).toBeHidden();
  await offPanel.close();
  await worker.evaluate(async () => chrome.storage.local.remove('ai'));

  // @feature PDF-01 PDF-07
  const pdfAddress = `http://127.0.0.1:${port}/sample.pdf`;
  const pdfPanel = await openPanel({ id: 999100, url: pdfAddress });
  await expect(pdfPanel.getByRole('heading', { name: 'This is a PDF' })).toBeVisible();
  const opened = context.waitForEvent('page', page => page.url().includes('/pdf.html'));
  await pdfPanel.getByRole('button', { name: 'Read this PDF in Pleat Reader' }).click();
  const automaticPdf = await opened;
  await expect(automaticPdf.locator('.reader')).toBeVisible();
  await expect(automaticPdf.locator('.block').last()).toContainText('Automatically opened from the current PDF tab.');
  await automaticPdf.reload();
  await expect(automaticPdf.locator('.block').last()).toContainText('Automatically opened from the current PDF tab.');
  await pdfPage.reload();
  await expect(pdfPage.locator('.block').last()).toContainText('A PDF paragraph ready for reading.');
  await pdfPanel.close();

  // @feature PDF-08
  // On Pleat Reader's own PDF tab, the panel shows the PDF's Contents from its bookmarks, with the page
  // each starts on. Picking a row moves the reader there; the reader's own rail returns when the panel goes.
  const book = await context.newPage();
  await book.setViewportSize({ width: 1100, height: 800 });
  await book.goto(`chrome-extension://${id}/pdf.html`);
  await book.bringToFront();
  const bookTab = await book.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  const bookPanel = await openPanel({ id: bookTab, url: `chrome-extension://${id}/pdf.html` });
  await expect(bookPanel.getByRole('heading', { name: 'Choose a PDF to read' })).toBeVisible();
  await openPdf(book, 'guide.pdf', bookmarkedPdf());
  const bookRows = bookPanel.locator('nav .row');
  await expect(bookRows).toHaveCount(2);
  await expect(bookRows.nth(0)).toContainText('Getting started');
  await expect(bookRows.nth(1)).toContainText('Advanced use');
  await expect(bookRows.nth(1)).toContainText('p. 2');
  await expect(bookPanel.getByRole('button', { name: 'On page' })).toHaveCount(0);
  await expect(bookPanel.getByRole('button', { name: 'Reader view' })).toHaveAttribute('aria-pressed', 'true');
  await expect(book.locator('.rail')).toBeHidden();
  await expect(book.locator('.rail-label')).toHaveAttribute('hidden', '');
  await bookRows.nth(1).click();
  await expect(book.locator('.block.active')).toContainText('Advanced use');
  await expect(bookRows.nth(1)).toHaveAttribute('aria-current', 'location');
  // Off closes the reader to the file chooser; a row opens it again at that part.
  await bookPanel.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(book.locator('.reader')).toHaveCount(0);
  await bookRows.nth(0).click();
  await expect(book.locator('.block.active')).toContainText('Getting started');
  await expect(bookPanel.getByRole('button', { name: 'Reader view' })).toHaveAttribute('aria-pressed', 'true');
  await bookPanel.screenshot({ path: 'test-results/panel-pdf-contents.png' });
  await bookPanel.close();
  await expect(book.locator('.rail.compact')).toBeVisible();
  await book.close();

  // @feature PANEL-03
  // The panel explains pages it cannot read, and asks for a refresh when the page has no current content script.
  const storePanel = await openPanel({ id: 999001, url: 'https://chromewebstore.google.com/detail/pleat' });
  await expect(storePanel.getByRole('heading', { name: 'Pleat Reader can’t read this page' })).toBeVisible();
  await storePanel.screenshot({ path: 'test-results/panel-restricted.png' });
  const internalPanel = await openPanel({ id: 999002, url: 'chrome://settings/' });
  await expect(internalPanel.getByRole('heading', { name: 'Nothing to read here' })).toBeVisible();
  const stalePanel = await openPanel({ id: 999003, url: 'https://example.com/' });
  await expect(stalePanel.getByRole('heading', { name: 'Refresh to start reading' })).toBeVisible();
  await expect(stalePanel.getByRole('button', { name: 'Refresh page', exact: true })).toBeVisible();
  await stalePanel.screenshot({ path: 'test-results/panel-stale.png' });
  await Promise.all([storePanel.close(), internalPanel.close(), stalePanel.close()]);

  // @feature PANEL-01 PANEL-03
  // The real side panel, opened by a click the way the toolbar icon opens it, with nothing standing in
  // for the browser: it finds the active tab itself, follows tab switches, and explains pages it can't read.
  const liveNews = await context.newPage();
  await liveNews.goto(`http://127.0.0.1:${port}/fixture/news-headless-2.html`);
  const opener = await context.newPage();
  await opener.goto(`chrome-extension://${id}/pdf.html`);
  await opener.evaluate(() => {
    const button = Object.assign(document.createElement('button'), {
      id: 'open-side-panel',
      textContent: 'Open side panel',
    });
    button.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
    button.onclick = async () => chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id });
    document.body.append(button);
  });
  await opener.click('#open-side-panel');
  await opener.close();
  await liveNews.bringToFront();
  const [debugPort] = (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
  const debugging = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  const findPanel = async () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const found = debugging
        .contexts()
        .flatMap(item => item.pages())
        .find(page => page.url() === `chrome-extension://${id}/sidepanel.html`);
      if (found) return found;
      await new Promise(done => setTimeout(done, 100));
    }
    throw new Error('The side panel did not open.');
  };
  const sidePanel = await findPanel();
  await expect(sidePanel.locator('nav .row').first()).toContainText('The lawyer of United States president-elect');
  const liveWiki = await context.newPage();
  await liveWiki.goto(`http://127.0.0.1:${port}/fixture/wikipedia-spacing-effect.html`);
  await liveWiki.bringToFront();
  await expect(sidePanel.locator('nav .row').filter({ hasText: 'Semantic priming' })).toBeVisible();
  await liveNews.bringToFront();
  await expect(sidePanel.locator('nav .row').first()).toContainText('The lawyer of United States president-elect');
  await liveNews.goto('about:blank');
  await expect(sidePanel.getByRole('heading', { name: 'Nothing to read here' })).toBeVisible();
  await sidePanel.evaluate(() => window.close());
  await Promise.all([liveNews.close(), liveWiki.close()]);

  console.log(
    'Browser checks passed: PDF reader, image-only PDFs, PDF reload recovery, side panel Contents, On page highlight and pill, read aloud, Reader view with folded parts, Split with AI review, Points, settings, page states and cleanup.',
  );
} finally {
  await context.close();
  await new Promise(done => server.close(done));
  await rm(profile, { recursive: true, force: true });
}

// Chromium here is newer than the oldest supported Chrome (120). Remove the built-ins
// PDF.js needs that Chrome 120 lacks, in the page and in the PDF worker, and check
// that PDFs still open through the real worker thanks to src/pdf/polyfills/.
const removeNewerBuiltIns = `(() => {
  const remove = (owner, ...keys) => { for (const key of keys) if (owner) delete owner[key]; };
  const iteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  remove(iteratorPrototype, 'map', 'filter', 'take', 'drop', 'flatMap', 'reduce', 'toArray', 'forEach', 'some', 'every', 'find', 'constructor', Symbol.toStringTag);
  remove(globalThis, 'Iterator', 'Float16Array');
  remove(Set.prototype, 'union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom');
  remove(Map.prototype, 'getOrInsert', 'getOrInsertComputed');
  remove(WeakMap.prototype, 'getOrInsert', 'getOrInsertComputed');
  remove(Math, 'sumPrecise', 'f16round');
  remove(Promise, 'try');
  remove(Uint8Array, 'fromBase64', 'fromHex');
  remove(Uint8Array.prototype, 'toBase64', 'toHex', 'setFromBase64', 'setFromHex');
  remove(URL, 'parse');
  remove(Blob.prototype, 'bytes');
  remove(globalThis.Response?.prototype, 'bytes');
  remove(ReadableStream.prototype, 'values', Symbol.asyncIterator);
  remove(Array, 'fromAsync');
  remove(RegExp, 'escape');
  remove(Error, 'isError');
})();
`;
const polyfilledFeatures = () => {
  // PDF.js adds Iterator.prototype.join when it loads; until then there is nothing to inspect.
  if (typeof globalThis.Iterator?.prototype.join !== 'function') return null;
  return [
    Iterator,
    Iterator.prototype.map,
    Iterator.prototype.toArray,
    Set.prototype.intersection,
    Map.prototype.getOrInsertComputed,
    WeakMap.prototype.getOrInsert,
    Math.sumPrecise,
    Promise.try,
    Uint8Array.fromBase64,
    Uint8Array.prototype.toHex,
    URL.parse,
    Blob.prototype.bytes,
    Response.prototype.bytes,
    ReadableStream.prototype[Symbol.asyncIterator],
  ].map(feature => typeof feature === 'function' && !String(feature).includes('[native code]'));
};

/** A worker is reported before its module runs, so poll until PDF.js has loaded in it. */
async function inspectWorker(worker) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const features = await worker.evaluate(polyfilledFeatures).catch(() => null);
    if (features) return { url: worker.url(), features };
    await new Promise(done => setTimeout(done, 10));
  }
}
async function withOldChrome(workerPolyfills, check) {
  const copy = resolve(`test-results/dist-chrome120-${workerPolyfills ? 'polyfilled' : 'unpolyfilled'}`);
  await rm(copy, { recursive: true, force: true });
  await cp(extension, copy, { recursive: true });
  const workerFile = (await readdir(resolve(copy, 'assets'))).find(file => /^worker-.*\.js$/.test(file));
  if (!workerFile) throw new Error('Bundled PDF worker not found.');
  const code = await readFile(resolve(copy, 'assets', workerFile), 'utf8');
  // Polyfills skip anything already present, so an undefined Iterator binding keeps
  // them out of the worker without depending on minified names.
  const disablePolyfills = workerPolyfills ? '' : 'globalThis.Iterator = undefined;\n';
  await writeFile(resolve(copy, 'assets', workerFile), removeNewerBuiltIns + disablePolyfills + code);
  const oldProfile = await mkdtemp(resolve('test-results/profile-'));
  const oldContext = await launch(oldProfile, copy);
  try {
    await oldContext.addInitScript({ content: removeNewerBuiltIns });
    await oldContext.addInitScript(() => {
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init) {
        return attach.call(this, { ...init, mode: 'open' });
      };
    });
    const background = oldContext.serviceWorkers()[0] || (await oldContext.waitForEvent('serviceworker'));
    const page = await oldContext.newPage();
    const errors = [],
      messages = [],
      workers = [];
    page.on('pageerror', error => errors.push(error.message));
    // The app destroys each PDF task (and its worker) after extraction, so inspect workers as they start.
    page.on('worker', worker => workers.push(inspectWorker(worker)));
    page.on('console', message => messages.push(message.text()));
    await page.goto(`chrome-extension://${new URL(background.url()).host}/pdf.html`);
    await check(page, errors, messages, workers);
  } finally {
    await oldContext.close();
    await rm(oldProfile, { recursive: true, force: true });
    await rm(copy, { recursive: true, force: true });
  }
}
async function openPdf(page, name, buffer) {
  await page.locator('#file').setInputFiles({ name, mimeType: 'application/pdf', buffer });
  await page.locator('#open').click();
}

// @feature PDF-09
await withOldChrome(true, async (page, errors, messages, workers) => {
  // The newer built-ins really are gone, and the page sees the polyfills instead.
  const pageFeatures = await page.evaluate(polyfilledFeatures);
  expect(pageFeatures).toHaveLength(14);
  expect(pageFeatures).not.toContain(false);
  await openPdf(page, 'sample.pdf', pdf('Text read through polyfilled PDF.js.'));
  await expect(page.locator('.block').last()).toContainText('Text read through polyfilled PDF.js.');
  await page.locator('.close').click();
  await openPdf(page, 'illustrated.pdf', pdf('Caption beside a picture.', true));
  await expect(page.locator('.block img')).toBeVisible();
  await expect(page.locator('.stage')).toContainText('Caption beside a picture.');
  expect(
    await page.locator('.block img').evaluate(async img => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }),
  ).toEqual([2, 2]);
  await page.locator('.close').click();
  await openPdf(page, 'image-only.pdf', pdf('', true));
  await expect(page.locator('#status')).toContainText('without selectable text');
  await expect(page.locator('.block img')).toBeVisible();
  await page.locator('.close').click();
  await openPdf(page, 'bad.pdf', Buffer.from('invalid'));
  await expect(page.locator('#status')).toContainText('Invalid PDF');
  expect(errors).toEqual([]);
  const inspected = (await Promise.all(workers)).filter(Boolean);
  expect(inspected.length).toBeGreaterThan(0);
  for (const { url, features } of inspected) {
    expect(url).toMatch(/\/assets\/worker-[^/]+\.js$/);
    expect(features).not.toContain(false);
  }
  expect(messages.filter(message => /fake worker|is not a function|is not defined/i.test(message))).toEqual([]);
});

// Negative control: without polyfills the same simulated browser cannot run the worker,
// which proves the check above would catch a missing polyfill.
await withOldChrome(false, async (page, errors, messages, workers) => {
  await openPdf(page, 'sample.pdf', pdf('This PDF should not open.'));
  // The worker throws while loading PDF.js, and PDF.js's main-thread fallback fails the same way.
  await expect(page.locator('#status')).toContainText('Setting up fake worker failed', { timeout: 15000 });
  await expect(page.locator('.reader')).toHaveCount(0);
  expect(workers.length).toBeGreaterThan(0);
  expect((await Promise.all(workers)).filter(Boolean)).toEqual([]);
});
console.log('Chrome 120 simulation passed: PDFs open with polyfills in the page and worker, and fail without them.');
