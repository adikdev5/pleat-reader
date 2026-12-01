// The text the reader has selected on the page, for Read selection.
import { EXCLUDED } from './targets';

export function selectedText(): { text: string; range: Range; element: HTMLElement } | undefined {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const element = node instanceof HTMLElement ? node : node.parentElement;
  if (!element || element.closest(EXCLUDED)) return;
  const text = selection.toString().trim();
  return text ? { text, range: range.cloneRange(), element } : undefined;
}
