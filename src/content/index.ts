// The page side of the side panel. Each open panel connects a port to the tab it shows; the
// port closing (panel closed, page left) removes everything drawn here. A panel going to another
// tab says so first: the session, its reading mode included, waits for the panel to come back.
import { type PageToPanel, PANEL_PORT, type PanelToPage } from '../shared/messages';
import { CONTENT_VERSION } from '../shared/protocol';
import { DEFAULTS, normalizeSettings, readSettings, type Settings } from '../shared/settings';
import { PageSession, type Session } from './page-session';
import { isVideoFeed, isVideoPage, VideoSession } from './video-session';

let settings: Settings = { ...DEFAULTS };
let session: Session | undefined;
/** The address the session was made for: YouTube changes videos without loading a new page. */
let sessionUrl = '';
let port: chrome.runtime.Port | undefined;

const post = (message: PageToPanel) => {
  try {
    port?.postMessage(message);
  } catch {
    /* The panel closed. */
  }
};

chrome.runtime.onConnect.addListener(connected => {
  if (connected.name !== PANEL_PORT) return;
  port = connected;
  const pdf =
    document.contentType === 'application/pdf' ||
    Boolean(document.querySelector('embed[type="application/pdf"],object[type="application/pdf"]'));
  post({ type: 'hello', version: CONTENT_VERSION, pdf });
  if (!(session && !pdf && sessionUrl === location.href && session.resume())) {
    session?.destroy();
    session = undefined;
    if (pdf) return;
    if (isVideoFeed()) {
      post({ type: 'no-contents', reason: 'video-feed' });
      return;
    }
    const started: Session = isVideoPage() ? new VideoSession(post, settings) : new PageSession(post, settings);
    session = started;
    sessionUrl = location.href;
    void started.start().catch(error => {
      console.warn('Pleat Reader could not read this page', error);
      post({ type: 'no-contents', reason: 'no-text' });
    });
  }
  const current = session;
  if (!current) return;
  let away = false;
  connected.onMessage.addListener((message: PanelToPage) => {
    if (message.type === 'away') away = true;
    else current.handle(message);
  });
  connected.onDisconnect.addListener(() => {
    // A panel that already came back on a new port keeps the session.
    if (port !== connected) return;
    port = undefined;
    if (away || session !== current) return;
    current.destroy();
    session = undefined;
  });
});

// Keyboard shortcuts arrive from the background worker (chrome.commands).
chrome.runtime.onMessage.addListener((message: { type?: string; command?: 'read' | 'points' }) => {
  if (message?.type === 'pleat-command' && message.command) session?.command?.(message.command);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !Object.keys(DEFAULTS).some(key => key in changes)) return;
  const data = { ...settings } as Record<string, unknown>;
  for (const key of Object.keys(DEFAULTS)) if (key in changes) data[key] = changes[key].newValue;
  settings = normalizeSettings(data);
  session?.update(settings);
});

void readSettings()
  .then(next => {
    settings = next;
    session?.update(settings);
  })
  .catch(error => console.warn('Pleat Reader could not load settings', error));
