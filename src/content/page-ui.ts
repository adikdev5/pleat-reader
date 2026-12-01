// What the side panel draws on the page by itself: the chosen part's highlight, and a tint on the
// part a row points at. Reading happens in Read on page (the spotlight) or Reader view.

const ON = 'data-pleat-on',
  PREVIEW = 'data-pleat-preview';

export class PageMarks {
  private readonly style = document.createElement('style');

  constructor() {
    this.style.dataset.pleatUi = '';
    this.style.textContent = `
      [${ON}] { background-color: rgba(255, 214, 102, .24) !important; border-radius: 10px; box-shadow: 0 0 0 10px rgba(255, 214, 102, .24); transition: background-color .3s, box-shadow .3s; }
      [${PREVIEW}]:not([${ON}]) { background-color: rgba(163, 71, 42, .08) !important; border-radius: 8px; box-shadow: 0 0 0 8px rgba(163, 71, 42, .08); }
      @media (prefers-reduced-motion: reduce) { [${ON}] { transition: none; } }`;
    document.head.append(this.style);
  }

  /** Lights the chosen part on the page. */
  mark(elements: HTMLElement[]) {
    swap(ON, elements);
  }

  /** Pointing at a row in the panel tints its part. */
  preview(elements: HTMLElement[]) {
    swap(PREVIEW, elements);
  }

  destroy() {
    for (const name of [ON, PREVIEW]) swap(name, []);
    this.style.remove();
  }
}

function swap(attribute: string, elements: HTMLElement[]) {
  const keep = new Set(elements);
  document.querySelectorAll<HTMLElement>(`[${attribute}]`).forEach(element => {
    if (!keep.has(element)) element.removeAttribute(attribute);
  });
  for (const element of elements) element.setAttribute(attribute, '');
}
