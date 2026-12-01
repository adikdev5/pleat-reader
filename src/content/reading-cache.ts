// A block's text, prepared for reading aloud and kept until the page changes it.
import { collectText, type ReadingText } from './targets';

/** Prepared text and DOM word positions, never synthesized audio. */
export class ReadingCache {
  private entries = new Map<HTMLElement, ReadingText>();

  get(element: HTMLElement) {
    let reading = this.entries.get(element);
    if (!reading) {
      reading = collectText(element);
      this.entries.set(element, reading);
      if (this.entries.size > 32) this.entries.delete(this.entries.keys().next().value!);
    }
    return reading;
  }

  invalidate(records: MutationRecord[]) {
    for (const element of this.entries.keys()) {
      if (
        !element.isConnected ||
        records.some(
          record =>
            element.contains(record.target) || (record.target instanceof Element && record.target.contains(element)),
        )
      )
        this.entries.delete(element);
    }
  }

  clear() {
    this.entries.clear();
  }
}
