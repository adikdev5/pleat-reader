// The PDF reader page (pdf.html): opens a chosen file or a web address with PDF.js, shows it in
// Reader view, and brings it back after a reload.
import { ReaderView } from '../content/reader';
import { PANEL_PORT } from '../shared/messages';
import { pdfSource } from '../shared/pdf-source';
import { DEFAULTS, normalizeSettings, readSettings, type Settings } from '../shared/settings';
import { outlineEntries, type PdfTextItem, upgradeSavedBlocks } from './blocks';
import { type DocumentBlocks, documentBlocks, type PdfPage } from './document';
import { PdfPanel } from './panel';
import { getDocument, GlobalWorkerOptions } from './pdfjs';
import { type PdfSnapshot, restorePdfSnapshot, savePdfSnapshot } from './session';
import { extractPageImages, needsPagePreview, renderPagePreview } from './visuals';
import workerUrl from './worker?worker&url';
import './style.css';

type Pdf = Awaited<ReturnType<typeof getDocument>['promise']>;

interface PdfFile {
  data: Uint8Array;
  title: string;
  /** Chosen from the device, rather than downloaded from an address. */
  chosen: boolean;
}

const file = document.querySelector<HTMLInputElement>('#file')!;
const url = document.querySelector<HTMLInputElement>('#url')!;
const password = document.querySelector<HTMLInputElement>('#password')!;
const open = document.querySelector<HTMLButtonElement>('#open')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const status = document.querySelector<HTMLElement>('#status')!;
const MAX_BYTES = 50 * 1024 * 1024;

const settingsReady = readSettings().then(value => {
  settings = value;
});
const panel = new PdfPanel({
  reader: () => reader,
  open: () => reader ?? (snapshot ? showReader(snapshot) : undefined),
  close: closeReader,
  settings: () => settings,
});

const initialParams = new URLSearchParams(location.hash.slice(1));
const initialUrl = initialParams.get('url');

let reader: ReaderView | undefined;
let controller: AbortController | undefined;
let task: ReturnType<typeof getDocument> | undefined;
let settings: Settings = { ...DEFAULTS };
let snapshot: PdfSnapshot | undefined;
let startup = true;

function closeReader() {
  reader?.destroy();
  reader = undefined;
  panel.notify();
}

function showReader(document: PdfSnapshot) {
  // Older saved PDFs stored generated image labels as visible article text, and a "Page N" heading per page.
  for (const block of document.blocks) {
    if (block.image && /^Image \d+ on page \d+$/.test(block.text)) block.imageOnly = true;
  }
  document.blocks = upgradeSavedBlocks(document.blocks);
  snapshot = document;
  window.document.title = `${document.title} · Pleat Reader`;
  status.textContent = document.notice;
  reader?.destroy();
  const opened = new ReaderView(
    settings,
    () => {
      closeReader();
      open.focus();
    },
    patch => {
      settings = normalizeSettings({ ...settings, ...patch });
      reader?.update(settings);
      void chrome.storage.local.set(patch).catch(() => {
        status.textContent = 'Could not save preferences.';
      });
    },
    { blocks: document.blocks, paused: true },
  );
  reader = opened;
  panel.setDocument(document);
  panel.attach();
  return opened;
}

async function download(address: URL, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(address, { signal, credentials: 'include' });
  if (!response.ok)
    throw new Error(`Download failed (${response.status}). Save the PDF and choose it from your device.`);
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Choose a PDF smaller than 50 MB.');
  const stream = response.body?.getReader();
  if (!stream) throw new Error('Could not download this PDF. Choose a file from your device.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) throw new Error('Choose a PDF smaller than 50 MB.');
      chunks.push(value);
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** The page a bookmark points at, from 1. */
async function destinationPage(pdf: Pdf, dest: unknown): Promise<number | undefined> {
  const explicit: unknown = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
  const target: unknown = Array.isArray(explicit) ? explicit[0] : undefined;
  if (typeof target === 'number') return target + 1;
  return target && typeof target === 'object'
    ? (await pdf.getPageIndex(target as Parameters<Pdf['getPageIndex']>[0])) + 1
    : undefined;
}

/** The PDF's bytes: the chosen file, or else a download from the address, once the browser grants access to it. */
async function readFile(automatic: boolean, signal: AbortSignal): Promise<PdfFile> {
  const selected = file.files?.[0];
  if (selected) {
    if (selected.size > MAX_BYTES) throw new Error('Choose a PDF smaller than 50 MB.');
    return { data: new Uint8Array(await selected.arrayBuffer()), title: selected.name, chosen: true };
  }
  const { url: address, permission } = parseAddress(url.value);
  const granted = automatic
    ? await chrome.permissions.contains(permission)
    : await chrome.permissions.request(permission);
  if (!granted)
    throw new Error(
      address.protocol === 'file:'
        ? 'Enable “Allow access to file URLs” in Pleat Reader’s extension settings to open this PDF directly, or choose the file below.'
        : 'Site access was not granted. Click Open in Reader view to allow access, or choose the downloaded PDF.',
    );
  return { data: await download(address, signal), title: address.pathname.split('/').pop() || 'PDF', chosen: false };
}

function parseAddress(value: string): ReturnType<typeof pdfSource> {
  try {
    return pdfSource(value);
  } catch {
    throw new Error('Choose a PDF file or enter a valid web or local PDF address.');
  }
}

/** Starts PDF.js on the bytes, with the password typed (which is then cleared). */
function openPdf(data: Uint8Array): Promise<Pdf> {
  task = getDocument({
    data,
    password: password.value || undefined,
    cMapUrl: chrome.runtime.getURL('pdf-assets/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: chrome.runtime.getURL('pdf-assets/standard_fonts/'),
    wasmUrl: chrome.runtime.getURL('pdf-assets/wasm/'),
    useWasm: true,
  });
  password.value = '';
  return task.promise;
}

/** Reads every page in turn, showing progress, and turns them into reader blocks. */
async function readPdf(pdf: Pdf, signal: AbortSignal): Promise<DocumentBlocks> {
  if (pdf.numPages > 1000) throw new Error('Choose a PDF with 1,000 pages or fewer.');
  const outline = await outlineEntries(await pdf.getOutline().catch(() => null), dest =>
    destinationPage(pdf, dest),
  ).catch(() => []);
  const pages: PdfPage[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    signal.throwIfAborted();
    status.textContent = `Reading page ${pageNumber} of ${pdf.numPages}…`;
    pages.push(await readPage(pdf, pageNumber));
  }
  return documentBlocks(pages, outline);
}

/** A page's text and embedded images; a page drawn rather than written, with no images to show, also gets a preview. */
async function readPage(pdf: Pdf, pageNumber: number): Promise<PdfPage> {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  const items: PdfTextItem[] = content.items.filter(item => 'str' in item);
  const operators = await page.getOperatorList();
  const pictures = await extractPageImages(page).catch((error: unknown) => {
    console.warn('Could not extract embedded PDF images', error);
    return [];
  });
  let preview: Blob | undefined;
  let previewFailed = false;
  if (!pictures.length && needsPagePreview(operators.fnArray)) {
    try {
      preview = await renderPagePreview(page);
    } catch (error) {
      previewFailed = true;
      console.warn(`Could not render PDF page ${pageNumber}`, error);
    }
  }
  page.cleanup();
  return { number: pageNumber, items, language: content.lang || navigator.language, pictures, preview, previewFailed };
}

function failureMessage(error: unknown, canceled: boolean): string {
  if (canceled) return 'Loading canceled.';
  if (!(error instanceof Error)) return 'Could not open this PDF. Try a downloaded file.';
  if (error.name === 'PasswordException') return 'This PDF needs a valid password. Enter it above and try again.';
  return error.message;
}

async function loadPdf(automatic = false) {
  if (controller) return;
  controller = new AbortController();
  const signal = controller.signal;
  let loaded = false;
  open.disabled = true;
  cancel.hidden = false;
  status.textContent = 'Opening PDF…';
  panel.setDocument(snapshot, true);
  try {
    const { data, title, chosen } = await readFile(automatic, signal);
    signal.throwIfAborted();
    const { blocks, notice } = await readPdf(await openPdf(data), signal);
    signal.throwIfAborted();
    await settingsReady;
    signal.throwIfAborted();
    const nextSnapshot = { title, blocks, notice };
    await savePdfSnapshot(nextSnapshot).catch(() => {
      nextSnapshot.notice += ' This browser could not save the document for refresh.';
    });
    if (chosen) sessionStorage.removeItem('pleat:pdf-source');
    else sessionStorage.setItem('pleat:pdf-source', url.value);
    signal.throwIfAborted();
    showReader(nextSnapshot);
    loaded = true;
  } catch (error) {
    status.textContent = failureMessage(error, signal.aborted);
  } finally {
    await task?.destroy().catch(() => {});
    task = undefined;
    controller = undefined;
    open.disabled = false;
    cancel.hidden = true;
    if (!loaded) panel.setDocument(snapshot);
  }
}

GlobalWorkerOptions.workerSrc = workerUrl;

// The side panel connects to this tab as it does to a web page's content script.
chrome.runtime.onConnect.addListener(port => {
  if (port.name === PANEL_PORT) panel.connect(port);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const patch = Object.fromEntries(
    Object.entries(changes)
      .filter(([key]) => key in DEFAULTS && key !== 'enabled' && key !== 'readingMode')
      .map(([key, change]) => [key, change.newValue]),
  );
  if (!Object.keys(patch).length) return;
  settings = normalizeSettings({ ...settings, ...patch });
  reader?.update(settings);
});

if (initialUrl && /^(https?|file):\/\//i.test(initialUrl)) url.value = initialUrl;
// Keep a network source across reloads without leaving signed URLs in the address bar.
if (initialUrl) sessionStorage.setItem('pleat:pdf-source', initialUrl);
history.replaceState(null, '', location.pathname);
file.addEventListener('change', () => {
  if (file.files?.length) url.value = '';
});
url.addEventListener('input', () => {
  if (url.value) file.value = '';
});
cancel.addEventListener('click', () => {
  controller?.abort();
  void task?.destroy().catch(() => {});
});

document.querySelector('#open-form')!.addEventListener('submit', event => {
  event.preventDefault();
  if (!startup) void loadPdf();
});
open.disabled = true;
void (async () => {
  try {
    await settingsReady;
    if (initialUrl && initialParams.get('auto') === '1') await loadPdf(true);
    else {
      const saved = await restorePdfSnapshot();
      if (saved) showReader(saved);
      else {
        const source = sessionStorage.getItem('pleat:pdf-source');
        if (source) {
          url.value = source;
          await loadPdf(true);
        }
      }
    }
  } catch {
    status.textContent = 'Could not restore this PDF. Open its original tab or choose the file below.';
  } finally {
    startup = false;
    open.disabled = false;
  }
})();
