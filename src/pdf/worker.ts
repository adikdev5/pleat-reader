// PDF.js worker entry. Polyfills must evaluate before the worker code, which
// starts listening for the page as soon as it loads.
import './polyfills';
import 'pdfjs-dist/build/pdf.worker.mjs';
