// Points for one paragraph, shown by Read on page and both Reader view layouts. The side panel runs
// the AI; the page only asks and draws the answer. The page's own text is never changed.
import { aiName, geminiLogo, showLogo } from '../shared/ai-name';
import type { PointsReply } from '../shared/messages';

/** Asks for points; `update` hears "working", then the points or why there are none. Returns a cancel function. */
export type AskPoints = (text: string, language: string, update: (reply: PointsReply) => void) => () => void;

type Pending = Exclude<PointsReply, { state: 'done' }>;

export const POINTS_ICON =
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="7" r="1.3" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="5" cy="17" r="1.3" fill="currentColor" stroke="none"/><path d="M10 7h10M10 12h8M10 17h10"/></svg>';

export const POINTS_STYLE = `
  .points { font-size:inherit; line-height:1.6; }
  .points-list { margin:0; padding:0 0 0 1.1em; }
  .points-list li { margin:0 0 .45em; padding-left:.15em; }
  .points-list li:last-child { margin-bottom:0; }
  .points-list li::marker { color:var(--u-accent); }
  .points-list .term { font-weight:600; }
  .points-note { display:flex; align-items:center; gap:8px; margin:0; font-size:.8em; color:var(--u-muted); }
  .points-spin { flex:none; width:12px; height:12px; border:2px solid var(--u-line); border-top-color:var(--u-accent); border-radius:50%; animation:points-spin .8s linear infinite; }
  @keyframes points-spin { to { transform:rotate(360deg); } }
  @media (prefers-reduced-motion:reduce) { .points-spin { animation-duration:2.4s; } }
  .ai-tag { display:inline-block; padding:0 6px; border-radius:6px; box-shadow:inset 0 0 0 1px var(--u-line); color:var(--u-muted); font-size:11px; font-weight:400; line-height:1.6; letter-spacing:0; vertical-align:middle; }
  .ai-tag.logo { display:inline-flex; align-items:center; padding:0 2px; box-shadow:none; line-height:0; }
  .ai-tag[hidden] { display:none; }
  /* The small accent tab that opens Points for a block. */
  .points-button { display:inline-flex; align-items:center; gap:5px; height:22px; padding:0 10px 0 8px; border:1.5px solid var(--u-accent); background:var(--u-accent); color:var(--u-on-accent); font:600 11.5px/1 PleatLexend,Lexend,system-ui,sans-serif; letter-spacing:0; word-spacing:0; cursor:pointer; }
  .points-button svg { width:13px; height:13px; }
  .points-button[hidden] { display:none; }
  .points-button:hover { filter:brightness(1.08); }
  .points-button[aria-expanded='true'] { background:var(--u-surface); color:var(--u-accent); }
  .points-button:focus-visible,.points-head button:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
  /* The card's head: "Points", the AI mark, then Copy and Close. */
  .points-head { display:flex; align-items:center; gap:8px; font-size:12px; letter-spacing:0; word-spacing:0; color:var(--u-muted); }
  .points-head .close-points { margin-left:auto; width:28px; height:28px; padding:0; border:0; border-radius:8px; background:transparent; color:var(--u-muted); font:inherit; font-size:16px; line-height:1; cursor:pointer; }
  .points-head .close-points:hover { background:var(--u-tint); color:var(--u-ink); }
`;

/**
 * Draws a reply into `target`. With `words`, each bullet's text is added through it, so a reader
 * can wrap words for read-aloud highlighting; it is called with the bullet's term part, then its text.
 */
export function renderPoints(
  target: HTMLElement,
  reply: PointsReply,
  words?: (parent: HTMLElement, text: string) => void,
) {
  target.classList.add('points');
  target.dataset.state = reply.state;
  if (reply.state !== 'done') {
    target.replaceChildren(statusNote(reply));
    return;
  }
  const list = document.createElement('ul');
  list.className = 'points-list';
  list.setAttribute(
    'aria-label',
    reply.where === 'cloud' ? 'Points written by Gemini with your key' : `Points written by ${aiName} on this device`,
  );
  for (const point of reply.points) {
    const item = document.createElement('li');
    if (point.term) item.append(pointPart('term', `${point.term}: `, words));
    item.append(pointPart('text', point.text, words));
    list.append(item);
  }
  target.replaceChildren(list);
}

/** While points are being made (with the model's download progress), or why there are none. */
function statusNote(reply: Pending) {
  const note = document.createElement('p');
  note.className = 'points-note';
  note.setAttribute('role', 'status');
  if (reply.state !== 'working') {
    note.append(reply.message);
    return note;
  }
  const spin = document.createElement('span');
  spin.className = 'points-spin';
  spin.setAttribute('aria-hidden', 'true');
  note.append(
    spin,
    reply.download !== undefined && reply.download < 1
      ? `Downloading Chrome's on-device ${aiName}… ${Math.round(reply.download * 100)}%`
      : 'Making points…',
  );
  return note;
}

/** A bullet's term or text, its words added through `words` when given. */
function pointPart(className: string, content: string, words?: (parent: HTMLElement, text: string) => void) {
  const part = document.createElement('span');
  part.className = className;
  if (words) words(part, content);
  else part.textContent = content;
  return part;
}

/** The "AI" mark (the Gemini sparkle in Chrome) beside points, saying where they were written. */
export function aiTag(where: 'device' | 'cloud') {
  const tag = document.createElement('span');
  tag.className = 'ai-tag';
  if (showLogo) {
    tag.classList.add('logo');
    tag.innerHTML = geminiLogo(13);
    tag.setAttribute('role', 'img');
    tag.setAttribute(
      'aria-label',
      where === 'cloud' ? 'Written by Gemini with your key' : 'Written by Gemini on this device',
    );
  } else tag.textContent = aiName;
  tag.title =
    where === 'cloud'
      ? "Points written by Gemini with your key. The page's text is unchanged."
      : `Points written by on-device ${aiName}. The page's text is unchanged.`;
  return tag;
}
