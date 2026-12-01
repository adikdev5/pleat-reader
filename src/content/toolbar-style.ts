// Shared line icons and the pill controls used by Reader view and the page widget.
// Icon buttons keep their text as the accessible name; the text is hidden visually
// and the icon is drawn by a mask, so changing textContent never removes the icon.
const PATHS = {
  play: '<path d="M8 5.5v13l11-6.5Z" fill="black" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  sound: '<path d="m11 4-6 5H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="m11 4-6 5H2v6h3l6 5ZM16 9l6 6m0-6-6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  previous: '<path d="m15 6-6 6 6 6"/>',
  // Lines with an arrow running down them: "keep reading down the page".
  autoNext: '<path d="M4 6h9M4 12h9M4 18h6M18 5v13M15 15l3 3 3-3"/>',
  book: '<path d="M12 5v15M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  select:
    '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 10h8M8 14h5"/>',
};

/** "Done · next up" and the name of what comes next: the end of a Reader section, and a video's checkpoint card. */
export const UP_NEXT_STYLE = `
  .kicker { font-size:12px; letter-spacing:.08em; text-transform:uppercase; color:var(--u-muted); }
  .up-next { font-size:20px; font-weight:600; line-height:1.3; }
`;

/** A paragraph's video time, as a small button that plays from there: Reader view and Read along. Each places it. */
export const STAMP_STYLE = `
  .stamp { display:inline-flex; align-items:center; gap:5px; padding:2px 9px 2px 7px; border:1px solid var(--u-line); border-radius:999px; background:var(--u-bg); color:var(--u-ink); font:500 12px/1.5 PleatLexend, system-ui, sans-serif; letter-spacing:0; word-spacing:0; font-variant-numeric:tabular-nums; cursor:pointer; transition:color .15s ease, border-color .15s ease, background-color .15s ease; }
  .stamp:hover { background:var(--u-tint); border-color:var(--u-accent); color:var(--u-ink); }
  .stamp svg { flex:none; color:var(--u-accent); }
  .stamp:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
`;

export const TOOLBAR_STYLE = `
  button { font:inherit; color:inherit; cursor:pointer; }
  button:disabled { opacity:.35; cursor:default; }
  button:focus-visible,select:focus-visible,input:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
  .pill { display:flex; align-items:center; gap:2px; padding:6px; background:var(--u-surface); color:var(--u-ink); border:1px solid var(--u-line); border-radius:999px; box-shadow:var(--u-shadow); }
  .divider { width:1px; height:20px; margin:0 4px; background:var(--u-line); flex:none; }
  .divider[hidden] { display:none; }
  .icon-btn { position:relative; display:inline-flex; align-items:center; justify-content:center; flex:none; width:44px; height:44px; padding:0; border:0; border-radius:999px; background:transparent; color:inherit; font-size:0; line-height:0; overflow:hidden; white-space:nowrap; }
  .icon-btn[hidden] { display:none; }
  .icon-btn::before { content:''; width:19px; height:19px; flex-shrink:0; background:currentColor; mask:var(--icon) center/contain no-repeat; -webkit-mask:var(--icon) center/contain no-repeat; }
  .icon-btn:not(:disabled):hover { background:var(--u-tint); }
  .icon-btn.accent { background:var(--u-accent); color:var(--u-on-accent); }
  .icon-btn.accent:not(:disabled):hover { background:var(--u-accent); filter:brightness(1.08); }
  .icon-btn[aria-pressed='true'],.icon-btn[role='switch'][aria-checked='true'],.icon-btn[aria-expanded='true'] { background:var(--u-accent-soft); color:var(--u-accent); box-shadow:inset 0 0 0 1.5px var(--u-accent); }
  .icon-btn[role='switch'][aria-checked='false'] { color:var(--u-muted); }
  .icon-btn.quiet { color:var(--u-muted); }
  .icon-btn.labeled { width:auto; gap:7px; padding:0 14px 0 12px; font-size:13px; font-weight:500; line-height:1; }
  .icon-btn.labeled::before { width:18px; height:18px; }
  .play { --icon:${icon('play')}; }
  .play:not([data-paused='true']),.stop { --icon:${icon('pause')}; }
  .stop[aria-pressed='true'] { --icon:${icon('play')}; }
  .tts { --icon:${icon('sound')}; }
  .tts[aria-checked='false'] { --icon:${icon('muted')}; }
  .auto-next { --icon:${icon('autoNext')}; }
  .next { --icon:${icon('next')}; }
  .previous { --icon:${icon('previous')}; }
  .reader-button { --icon:${icon('book')}; }
  .exit,.close { --icon:${icon('close')}; }
  .text-btn { display:inline-flex; align-items:center; gap:8px; min-height:44px; padding:0 16px 0 12px; border:0; border-radius:999px; background:var(--u-accent); color:var(--u-on-accent); font-size:14px; font-weight:500; white-space:nowrap; }
  .text-btn[hidden] { display:none; }
  .text-btn::before { content:''; width:16px; height:16px; background:currentColor; mask:var(--icon) center/contain no-repeat; -webkit-mask:var(--icon) center/contain no-repeat; }
  .read { --icon:${icon('select')}; }
  .segmented { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:4px; padding:4px; border-radius:12px; background:var(--u-well); box-shadow:inset 0 0 0 1px var(--u-line); }
  .segmented button { min-height:36px; padding:0 6px; border:0; border-radius:9px; background:transparent; color:var(--u-muted); font-size:13px; }
  .segmented button:not([aria-pressed='true']):hover { background:var(--u-tint); color:var(--u-ink); }
  .segmented button[aria-checked='true'],.segmented button[aria-pressed='true'] { background:var(--u-surface); color:var(--u-ink); font-weight:500; box-shadow:0 0 0 1px var(--u-control),0 1px 2px rgba(0,0,0,.14); }
  .switch { position:relative; flex:none; width:44px; height:26px; padding:0; border:0; border-radius:999px; background:var(--u-control); font-size:0; }
  .switch::after { content:''; position:absolute; top:3px; left:3px; width:20px; height:20px; border-radius:50%; background:var(--u-surface); box-shadow:0 1px 2px rgba(0,0,0,.25); transition:transform .15s ease; }
  .switch[aria-checked='true'] { background:var(--u-accent); }
  .switch[aria-checked='true']::after { transform:translateX(18px); background:var(--u-on-accent); }
  .switch:disabled { opacity:.4; }
  .panel { background:var(--u-surface); color:var(--u-ink); border:1px solid var(--u-line); border-radius:20px; box-shadow:var(--u-shadow); padding:18px; display:grid; gap:16px; font-size:13px; line-height:1.4; }
  .panel[hidden] { display:none; }
  .panel .label { color:var(--u-muted); }
  .panel .row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .panel .row[hidden] { display:none; }
  .panel .field { display:grid; gap:8px; }
  .panel .field[hidden] { display:none; }
  .panel input[type='range'] { width:100%; accent-color:var(--u-accent); margin:0; }
  .panel input[type='checkbox'] { width:18px; height:18px; accent-color:var(--u-accent); margin:0; }
  .panel input[type='color'] { width:44px; height:32px; padding:2px; border:1px solid var(--u-control); border-radius:8px; background:var(--u-well); }
  .panel select { font:inherit; color:var(--u-ink); background:var(--u-well); border:1px solid var(--u-control); border-radius:8px; padding:6px 8px; }
  .stepper { display:flex; align-items:center; gap:4px; }
  .stepper button { width:36px; height:36px; padding:0; border:1px solid var(--u-control); border-radius:10px; background:var(--u-surface); box-shadow:0 1px 0 var(--u-control); }
  .stepper button:not(:disabled):hover { background:var(--u-tint); }
  .stepper output { min-width:40px; text-align:center; }
  .sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
  @media (pointer:coarse) { .icon-btn { width:48px; height:48px; } }
  @media (prefers-reduced-motion:reduce) { .switch::after { transition:none; } }
`;

/**
 * The bar under the block being waited on: a countdown that fills, or a slide while a voice starts. Each view
 * places the bar itself (left, right, bottom).
 */
export function cueStyle(target: string) {
  return `
  ${target}[data-cue]::after { content:''; position:absolute; height:3px; border-radius:2px; background:var(--u-accent); pointer-events:none; }
  ${target}[data-cue='countdown']::after { transform-origin:left center; animation:pleat-fill var(--wait,1s) linear forwards; }
  ${target}[data-cue='voice']::after { background:linear-gradient(var(--u-accent),var(--u-accent)) no-repeat,var(--u-line); background-size:30% 100%,100% 100%; animation:pleat-slide 1s ease-in-out infinite alternate; }
  @keyframes pleat-fill { from { transform:scaleX(0); } to { transform:scaleX(1); } }
  @keyframes pleat-slide { from { background-position:0% 0,0 0; } to { background-position:100% 0,0 0; } }
  @media (prefers-reduced-motion:reduce) { ${target}[data-cue='countdown']::after { animation:none; opacity:.5; } ${target}[data-cue='voice']::after { animation:none; } }
`;
}

/** One of the line icons as a CSS mask image. */
function icon(name: keyof typeof PATHS): string {
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`)}")`;
}
