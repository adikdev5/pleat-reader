// The only entry point to PDF.js on the page: polyfills must evaluate first.
import './polyfills';

export { getDocument, GlobalWorkerOptions, ImageKind, OPS } from 'pdfjs-dist';
