// A PDF page's pictures: its embedded images, and a preview of the whole page when it is a scan
// or a drawn figure.
import type { PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import { ImageKind, OPS } from './pdfjs';

/** A decoded image as PDF.js hands it over: a bitmap, or raw pixels of an `ImageKind`. */
interface PdfImage {
  width: number;
  height: number;
  bitmap?: ImageBitmap;
  kind?: number;
  data: Uint8Array | Uint8ClampedArray;
}

const IMAGE_OPS = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageMaskXObject,
  OPS.paintImageMaskXObjectRepeat,
]);
const DRAWING_OPS = new Set<number>([OPS.constructPath, OPS.shadingFill]);

/** Operators that paint an embedded picture (not a mask). */
const EMBEDDED_OPS = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
]);

/** Extract the embedded raster resources, independently of page text/background. */
export async function extractPageImages(page: PDFPageProxy): Promise<Blob[]> {
  const operators = await page.getOperatorList();
  const images: Blob[] = [];
  const seen = new Set<unknown>();
  for (let i = 0; i < operators.fnArray.length; i++) {
    if (!EMBEDDED_OPS.has(operators.fnArray[i])) continue;
    const key: unknown = operators.argsArray[i][0];
    if (seen.has(key)) continue;
    seen.add(key);
    const data = await imageData(page, key);
    if (data?.width && data.height) images.push(await pngOf(data));
  }
  return images;
}

/** An image by its name in the page's objects (`g_` names are shared across pages), or the image itself. */
function imageData(page: PDFPageProxy, key: unknown): Promise<PdfImage | undefined> | PdfImage | undefined {
  if (typeof key !== 'string') return key as PdfImage | undefined;
  return new Promise(resolve => (key.startsWith('g_') ? page.commonObjs : page.objs).get(key, resolve));
}

async function pngOf(data: PdfImage): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = data.width;
  canvas.height = data.height;
  try {
    const context = canvas.getContext('2d')!;
    if (data.bitmap) context.drawImage(data.bitmap, 0, 0);
    else {
      const pixels = context.createImageData(data.width, data.height);
      copyPixels(data, pixels.data);
      context.putImageData(pixels, 0, 0);
    }
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not extract PDF image.'))), 'image/png'),
    );
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Raw pixels of an `ImageKind` as RGBA. */
function copyPixels({ width, height, kind, data }: PdfImage, rgba: Uint8ClampedArray) {
  const count = width * height;
  switch (kind) {
    case ImageKind.RGBA_32BPP:
      for (let p = 0; p < count; p++) rgba.set(data.subarray(p * 4, p * 4 + 4), p * 4);
      return;
    case ImageKind.RGB_24BPP:
      for (let p = 0; p < count; p++) {
        rgba.set(data.subarray(p * 3, p * 3 + 3), p * 4);
        rgba[p * 4 + 3] = 255;
      }
      return;
    case ImageKind.GRAYSCALE_1BPP: {
      // One bit a pixel, each row starting on a new byte.
      const rowBytes = Math.ceil(width / 8);
      for (let p = 0; p < count; p++) {
        const row = Math.floor(p / width);
        const column = p % width;
        const value = data[row * rowBytes + (column >> 3)] & (128 >> (column % 8)) ? 255 : 0;
        rgba.set([value, value, value, 255], p * 4);
      }
      return;
    }
    default:
      throw new Error('Unsupported PDF image format.');
  }
}

/** Keep the original page for illustrations, scans, and drawn diagrams/tables. */
export function needsPagePreview(operators: number[]) {
  return operators.some(operator => IMAGE_OPS.has(operator) || DRAWING_OPS.has(operator));
}

export async function renderPagePreview(page: PDFPageProxy): Promise<Blob> {
  const size = page.getViewport({ scale: 1 });
  const scale = Math.min(1.6, 1200 / size.width, 1600 / size.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error('Could not render this PDF page.'))),
        'image/jpeg',
        0.82,
      ),
    );
  } finally {
    canvas.width = canvas.height = 0;
  }
}
