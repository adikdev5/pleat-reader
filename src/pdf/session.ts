// The open PDF, saved in IndexedDB for a day, so the tab survives a reload.
import type { PdfBlock } from './blocks';

export interface PdfSnapshot {
  title: string;
  blocks: PdfBlock[];
  notice: string;
}

const SESSION_KEY = 'pleat:pdf-document';
const LIFETIME = 24 * 60 * 60 * 1000;

export async function savePdfSnapshot(snapshot: PdfSnapshot) {
  const db = await database();
  const id = crypto.randomUUID();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('documents', 'readwrite');
      const store = tx.objectStore('documents');
      store.put({ id, savedAt: Date.now(), ...snapshot });
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        if (entry.value.savedAt < Date.now() - LIFETIME) entry.delete();
        entry.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    sessionStorage.setItem(SESSION_KEY, id);
  } finally {
    db.close();
  }
}

async function database() {
  // Snapshots saved before the rename to Pleat Reader; nothing reads them now.
  indexedDB.deleteDatabase('unwall-pdf-sessions');
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pleat-pdf-sessions', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('documents', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function restorePdfSnapshot(): Promise<PdfSnapshot | undefined> {
  const id = sessionStorage.getItem(SESSION_KEY);
  if (!id) return;
  const db = await database();
  try {
    return await new Promise<PdfSnapshot | undefined>((resolve, reject) => {
      const tx = db.transaction('documents', 'readwrite');
      const store = tx.objectStore('documents');
      const request = store.get(id);
      let snapshot: PdfSnapshot | undefined;
      request.onsuccess = () => {
        const value = request.result;
        if (value && value.savedAt >= Date.now() - LIFETIME) snapshot = value;
        else {
          store.delete(id);
          sessionStorage.removeItem(SESSION_KEY);
        }
      };
      tx.oncomplete = () => resolve(snapshot);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
