// On page's UI: the outline round the paragraph, its status label, the Points tab and card, and the toolbar.
import { aiName } from '../shared/ai-name';
import { LOGO } from './logo';
import { POINTS_ICON, POINTS_STYLE } from './points-ui';
import { cueStyle, TOOLBAR_STYLE } from './toolbar-style';

/** On page's stylesheet, inside its shadow root. Colors are the theme's --u-* properties (shared/theme.ts). */
const SPOTLIGHT_STYLE = `${TOOLBAR_STYLE}
      * { box-sizing:border-box; pointer-events:none; }
      .outline { position:fixed; border:2px solid var(--u-accent); border-radius:12px; box-shadow:0 0 0 6px var(--u-ring),0 0 0 100vmax var(--dim-overlay); }
      ${cueStyle('.outline')}
      .outline[data-cue]::after { left:10px; right:10px; bottom:-9px; }
      /* A quiet label: flat and muted, so it never reads as a button beside Points. */
      .reading-status { position:fixed; width:max-content; max-width:min(300px,calc(100vw - 16px)); padding:4px 9px; border-radius:6px; background:var(--u-surface); color:var(--u-muted); font:12px/1.4 PleatLexend,Lexend,system-ui,sans-serif; }
      .reading-status[hidden],.status-icon[hidden] { display:none; }
      .status-row { display:flex; align-items:center; gap:7px; }
      .status { display:block; overflow-wrap:anywhere; }
      .status-icon { flex:none; display:block; width:12px; height:12px; color:var(--u-accent); }
      .status-icon.spinner { border:2px solid var(--u-line); border-top-color:var(--u-accent); border-radius:50%; animation:spin .8s linear infinite; }
      @keyframes spin { to { transform:rotate(360deg); } }
      @media(prefers-reduced-motion:reduce) { .status-icon.spinner { animation-duration:2.4s; } }
      .toolbar { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 24px); color:var(--u-ink); font:14px/1.5 PleatLexend,Lexend,system-ui,sans-serif; }
      .toolbar,.toolbar * { pointer-events:auto; }
      .playback { display:flex; align-items:center; gap:2px; }
      .playback[hidden],.playback[hidden] + .divider { display:none; }
      .help { position:absolute; bottom:calc(100% + 10px); left:50%; transform:translateX(-50%); width:max-content; max-width:min(420px,calc(100vw - 24px)); padding:10px 14px; border-radius:14px; background:var(--u-surface); color:var(--u-ink); border:1px solid var(--u-line); box-shadow:var(--u-shadow); font-size:13px; line-height:1.45; text-align:center; }
      .help:not(.visible) { width:1px; height:1px; padding:0; border:0; overflow:hidden; clip-path:inset(50%); white-space:nowrap; box-shadow:none; }
      .tuck { display:none; width:52px; height:52px; padding:3px; border:0; border-radius:50%; background:conic-gradient(var(--u-accent) calc(var(--progress, 0) * 1turn), var(--u-line) 0); box-shadow:var(--u-shadow); }
      .tuck span { display:flex; align-items:center; justify-content:center; width:100%; height:100%; border-radius:50%; background:var(--u-surface); color:var(--u-ink); }
      .toolbar.tucked { left:auto; right:20px; transform:none; }
      .toolbar.tucked .pill,.toolbar.tucked .help { display:none; }
      .toolbar.tucked .tuck { display:block; }
      @media(max-width:600px) { .toolbar { bottom:12px; } .pill { flex-wrap:wrap; justify-content:center; border-radius:24px; } }
      ${POINTS_STYLE}
      /* A small accent tab on the outline's edge: low enough to clear the text, no shadow to shade it. */
      .points-toggle { position:fixed; border-radius:999px; pointer-events:auto; }
      .points-toggle * { pointer-events:none; }
      .points-card { position:fixed; max-height:min(45vh,420px); overflow:auto; overscroll-behavior:contain; padding:0 16px 14px; background:var(--u-surface); color:var(--u-ink); border:1px solid var(--u-line); border-radius:14px; box-shadow:var(--u-shadow); font:15px/1.6 PleatLexend,Lexend,system-ui,sans-serif; pointer-events:auto; scrollbar-width:thin; }
      .points-card * { pointer-events:auto; }
      .points-head { position:sticky; top:0; z-index:1; margin:0 0 6px; padding:10px 0 6px; background:var(--u-surface); }
      .points-head .copy-points { margin-left:auto; height:28px; padding:0 10px; border:1px solid var(--u-line); border-radius:8px; background:transparent; color:var(--u-muted); font:inherit; font-size:12px; cursor:pointer; }
      .points-head .copy-points:hover { background:var(--u-tint); color:var(--u-ink); }
      .points-head .copy-points[hidden] { display:none; }
      .points-head .copy-points:not([hidden]) + .close-points { margin-left:0; }
      .points-card:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
      .points-card[hidden] { display:none; }
    `;

/** On page's markup: the outline, status label, Points tab and card, and toolbar. */
export const spotlightHtml = `<style>${SPOTLIGHT_STYLE}</style><div class="outline" aria-hidden="true" hidden></div><div class="reading-status" hidden><div class="status-row"><span class="status-icon spinner" aria-hidden="true" hidden></span><span class="status-icon pause-icon" aria-hidden="true" hidden><svg viewBox="0 0 12 12" width="12" height="12"><rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor"/><rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor"/></svg></span><span class="status" role="status" aria-live="polite"></span></div></div>
    <button class="points-toggle points-button" type="button" aria-expanded="false" aria-controls="points-card" title="Show this paragraph as bullet points, one per term or point (${aiName})" hidden>${POINTS_ICON}<span>Points</span></button>
    <section class="points-card" id="points-card" aria-label="Points for this paragraph" tabindex="-1" hidden><div class="points-head"><span>Points</span><span class="ai-tag" hidden>${aiName}</span><button class="copy-points" type="button" title="Copy these points" hidden>Copy</button><button class="close-points" type="button" aria-label="Close points" title="Close points · the paragraph is unchanged">×</button></div><div class="points-body"></div></section>
    <div class="toolbar" role="toolbar" aria-label="Page reading controls">
      <div class="help" aria-live="polite"></div>
      <button class="tuck" aria-label="Show Pleat Reader controls" title="Show Pleat Reader controls"><span>${LOGO}</span></button>
      <div class="pill">
        <div class="playback" role="group" aria-label="Playback"><button class="read text-btn">Read now</button><button class="stop icon-btn accent">Stop reading</button></div>
        <span class="divider" aria-hidden="true"></span>
        <button class="tts icon-btn" role="switch" aria-label="Text to speech" aria-checked="true">TTS: On</button>
        <button class="auto-next icon-btn labeled" role="switch" aria-label="Auto-next paragraph" aria-checked="false">Auto-next</button>
        <span class="divider" aria-hidden="true"></span>
        <button class="reader reader-button icon-btn" title="Open Reader view">Reader view</button>
        <button class="exit icon-btn quiet" aria-label="Turn off Read on page" title="Close · Turn off Read on page">Close</button>
      </div>
    </div>`;
