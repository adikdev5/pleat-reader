// The background worker: default settings on install, the toolbar icon that opens the side panel,
// and the keyboard shortcuts.
import { DEFAULTS } from './shared/settings';

// The toolbar icon is one mark that reads in light and dark mode, so nothing swaps it.
// systemDark was recorded only to swap it.
chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.get(null).then(stored => {
    const missing = Object.fromEntries(Object.entries(DEFAULTS).filter(([key]) => !(key in stored)));
    return Promise.all([chrome.storage.local.set(missing), chrome.storage.local.remove('systemDark')]);
  });
});

// The toolbar icon opens the side panel; there is no popup. Alt+Shift+P does the same.
void chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(error => console.warn('Pleat Reader could not set up its side panel', error));
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-side-panel' && tab?.windowId !== undefined)
    void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  // Read block and Points act in the page, on the outlined block (On page) or the current one (Reader view).
  const name = command === 'read-block' ? 'read' : command === 'block-points' ? 'points' : undefined;
  if (name && tab?.id !== undefined)
    void chrome.tabs.sendMessage(tab.id, { type: 'pleat-command', command: name }).catch(() => {});
});
