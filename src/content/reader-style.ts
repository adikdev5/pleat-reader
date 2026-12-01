// Reader view's stylesheet, inside its shadow root. Colors are the theme's --u-* properties (shared/theme.ts).
import { POINTS_STYLE } from './points-ui';
import { READER_FONT_STYLE } from './reader-fonts';
import { READER_SETTINGS_STYLE } from './reader-settings';
import { cueStyle, STAMP_STYLE, TOOLBAR_STYLE, UP_NEXT_STYLE } from './toolbar-style';

export const READER_STYLE = `${TOOLBAR_STYLE}
  * { box-sizing:border-box; }
  .reader { position:fixed; inset:0; overflow:hidden; color-scheme:var(--u-scheme,light); background:var(--u-bg); color:var(--u-ink); font-family:PleatLexend,Lexend,system-ui,sans-serif; }
  header { position:absolute; inset:0 0 auto; z-index:3; display:flex; align-items:center; gap:4px; padding:14px 16px 14px 28px; background:var(--u-bg); font-size:14px; }
  /* A running head: the page's title, and under it the section being read, each with the full line. */
  .title { flex:1; min-width:0; display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; column-gap:12px; color:var(--u-muted); line-height:1.3; }
  .title .brand { grid-row:1 / span 2; display:flex; color:var(--u-ink); }
  .title .brand svg { width:23px; height:27px; }
  .title .page-title { grid-column:2; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-bottom: 1px; }
  .title:has(.section-name:not([hidden])) .page-title { font-size:12px; }
  .title .section-name { grid-column:2; min-width:0; display:flex; align-items:baseline; color:var(--u-ink); font-weight:500; white-space:nowrap; }
  .title .section-name .text { min-width:0; overflow:hidden; text-overflow:ellipsis; }
  .title .section-name .number,.section-end .up-next .number { margin-right:.35em; color:var(--u-muted); font-weight:400; font-variant-numeric:tabular-nums; }
  .title .section-name[hidden] { display:none; }
  ${READER_SETTINGS_STYLE}
  ${READER_FONT_STYLE}
  .stage { position:absolute; inset:72px 0 96px; overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; color-scheme:inherit; scrollbar-width:thin; padding:calc((100vh - 180px)/2) max(24px,calc((100vw - 760px)/2)); outline:none; }
  .reader.scroll .stage { padding:32px max(24px,calc((100vw - 760px)/2)) 72px; }
  .block { display:block; width:100%; border:0; text-align:start; font-size:var(--size); line-height:var(--leading,1.75); letter-spacing:.015em; word-spacing:.05em; font-weight:400; overflow-wrap:anywhere; min-width:0; padding:22px 30px; margin:18px 0; opacity:var(--fade); border-radius:18px; cursor:pointer; max-height:calc(100vh - 230px); overflow:auto; scrollbar-width:thin; transition:opacity .2s ease,background-color .2s ease; }
  .block.active { opacity:1; background:var(--u-tint); }
  .block { position:relative; }
  ${cueStyle('.block')}
  .block[data-cue]::after { left:30px; right:30px; bottom:10px; }
  .reader.scroll .block[data-cue]::after { left:0; right:0; bottom:-10px; }
  .block:focus-visible { outline:2px solid var(--u-accent); outline-offset:3px; }
  .reader.scroll .block { border-radius:0; padding:0; margin:0 0 1.25em; max-height:none; overflow:visible; cursor:text; transition:opacity 220ms ease-in-out; }
  /* Only tables scroll sideways: a scrolling block would clip the Points tab above it. */
  .reader.scroll .block.table { overflow-x:auto; }
  .reader.scroll .block.active { background:transparent; opacity:1; }
  .reader.scroll.hovering .block.hovered { opacity:1; }
  .reader.scroll .block.heading { margin:1.5em 0 .65em; }
  .reader.scroll .block.heading:first-child { margin-top:0; }
  .block.heading { font-size:calc(var(--size) * 1.25); font-weight:600; line-height:1.35; }
  .block.heading .block-text[data-number]::before { content:attr(data-number); margin-right:.5em; color:var(--u-muted); font-weight:500; font-variant-numeric:tabular-nums; }
  .reader.pleat .block.folded { display:none; }
  .reader.pleat .block.heading.closed { font-size:calc(var(--size) * .85); margin:0; padding:16px 30px; border-radius:0; border-top:1px solid var(--u-line); opacity:.8; max-height:none; }
  .reader.pleat .block.heading.closed:hover { opacity:1; background:var(--u-tint); }
  .fold { display:flex; align-items:center; gap:12px; width:100%; margin:0; padding:12px 30px; border:0; border-radius:12px; background:none; color:var(--u-muted); font-size:14px; line-height:1.4; text-align:start; }
  .fold::before { content:''; flex:1; min-width:48px; height:8px; background:var(--u-faint); mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M0 6.5 L6 1.5 L12 6.5' fill='none' stroke='black' stroke-width='1.2' stroke-linejoin='round'/%3E%3C/svg%3E") left center/12px 8px repeat-x; -webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M0 6.5 L6 1.5 L12 6.5' fill='none' stroke='black' stroke-width='1.2' stroke-linejoin='round'/%3E%3C/svg%3E") left center/12px 8px repeat-x; }
  .fold:hover { background:var(--u-tint); color:var(--u-ink); }
  .section-end { display:flex; flex-direction:column; align-items:flex-start; gap:10px; margin:28px 0 0; padding:22px 30px; border:1px solid var(--u-line); border-radius:16px; }
  ${UP_NEXT_STYLE}
  .section-end button { margin-top:4px; min-height:44px; padding:0 18px; border:0; border-radius:999px; background:var(--u-accent); color:var(--u-on-accent); font-family:inherit; font-size:14px; font-weight:600; cursor:pointer; }
  .section-end button:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
  .fold-label { flex:0 1 auto; max-width:70%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .reader.scroll .fold,.reader.scroll.pleat .block.heading.closed { padding-inline:0; }
  .reader.scroll .section-end { margin-top:12px; }
  .reader.pleat .block.heading.closed[data-folded]::after { content:attr(data-folded); display:block; margin-top:4px; font-size:13px; font-weight:400; letter-spacing:0; color:var(--u-muted); }
  .block { touch-action:pan-y pinch-zoom; }
  .block.table { overflow-wrap:normal; overflow-x:auto; max-height:none; }
  .block table { border-collapse:collapse; min-width:100%; font-family:inherit; font-size:clamp(15px,calc(var(--size) * .65),22px); line-height:1.45; letter-spacing:0; word-spacing:0; }
  .block th,.block td { border:0; border-bottom:1px solid var(--u-line); padding:6px 12px; text-align:left; vertical-align:top; }
  .block th { font-weight:600; }
  .block thead { border-top:2px solid var(--u-ink); border-bottom:1.5px solid var(--u-ink); }
  .block tbody:last-child tr:last-child > * { border-bottom:2px solid var(--u-ink); }
  .block caption { caption-side:top; padding:0 0 10px; text-align:left; font-weight:500; color:var(--u-muted); }
  .block sup,.block sub { font-size:.72em; line-height:0; }
  .block figure { margin:16px 0 0; text-align:center; }
  .reader.hide-images .block figure { display:none; }
  .block figure img { display:block; max-width:100%; max-height:min(72vh,1000px); height:auto; margin:auto; object-fit:contain; border-radius:10px; }
  .reader.scroll .block figure img { max-height:none; }
  .block.list-content { display:flex; gap:14px; }
  .spoken { background:var(--u-mark); color:inherit; border-radius:4px; }
  .spoken.joined { border-radius:0; }
  .spoken.joined.first { border-start-start-radius:4px; border-end-start-radius:4px; }
  .spoken.joined.last { border-start-end-radius:4px; border-end-end-radius:4px; }
  .reader.video { background:transparent; pointer-events:none; }
  .reader.video > * { pointer-events:auto; }
  .reader.video .block { max-height:none; overflow:visible; cursor:auto; }
  .video-size { display:inline-flex; align-items:center; gap:6px; height:44px; margin-right:4px; padding:0 14px 0 11px; border:1px solid var(--u-control); border-radius:12px; background:transparent; color:var(--u-ink); font:inherit; font-size:14px; cursor:pointer; }
  .video-size:hover { background:var(--u-tint); }
  .video-size:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
  @media (max-width:560px) { .video-size span { display:none; } .video-size { width:44px; padding:0; justify-content:center; } }
  ${STAMP_STYLE}
  .stamp { margin:0 0 8px; }
  footer { position:absolute; bottom:0; left:0; right:0; z-index:2; display:flex; justify-content:center; padding:12px 16px max(24px,env(safe-area-inset-bottom)); pointer-events:none; }
  footer .pill { pointer-events:auto; max-width:100%; }
  .status { min-width:0; max-width:280px; padding:0 14px 0 6px; font-size:13px; color:var(--u-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .rail { position:absolute; z-index:2; left:12px; top:50%; transform:translateY(-50%); display:flex; flex-direction:column; width:56px; height:min(calc(var(--count) * 22px),calc(100vh - 220px)); }
  .rail[hidden],.rail.compact[hidden] { display:none; }
  .tick { flex:1 1 0; min-height:0; max-height:22px; width:100%; padding:0 0 0 12px; border:0; background:transparent; display:flex; align-items:center; cursor:pointer; }
  .tick::before,.part-tick::before { content:''; display:block; width:12px; height:2px; border-radius:2px; background:var(--u-faint); transition:width .12s ease,background-color .12s ease; }
  .tick.heading::before { width:22px; height:3px; }
  .tick.peeking::before { width:20px; height:3px; background:var(--u-ink); }
  .tick.heading.peeking::before { width:30px; }
  .tick.current::before { width:28px; height:3px; background:var(--u-accent); }
  .tick:focus-visible { outline:2px solid var(--u-accent); outline-offset:-2px; border-radius:4px; }
  .rail.compact { display:block; height:calc(100vh - 240px); }
  .rail.compact::after { content:''; position:absolute; left:12px; top:0; bottom:0; width:12px; border-radius:1px; pointer-events:none; color:var(--u-faint); background:repeating-linear-gradient(to bottom,currentColor 0 2px,transparent 2px 9px); }
  .rail.compact .tick { position:absolute; z-index:2; left:0; height:12px; max-height:none; margin-top:-6px; }
  .rail.compact .tick:not(.heading)::before { width:16px; }
  .rail.compact .tick.section-here::before { background:var(--u-ink); }
  .rail-mark { position:absolute; z-index:3; left:12px; height:3px; margin-top:-1.5px; border-radius:2px; pointer-events:none; }
  .rail-mark[hidden] { display:none; }
  .rail-mark.here { width:28px; background:var(--u-accent); }
  .rail-mark.hover { width:20px; background:var(--u-ink); }
  .rail-mark.hover.heading { width:30px; }
  .rail-label { position:absolute; z-index:2; left:62px; max-width:180px; transform:translateY(-50%); font-size:12px; font-weight:500; color:var(--u-accent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; transition:opacity .12s ease; }
  .rail-label[hidden],.reader.peeking .rail-label { opacity:0; }
  .peek { position:absolute; z-index:4; left:80px; width:min(280px,calc(100vw - 100px)); padding:12px 14px; display:grid; grid-template-columns:minmax(0,1fr); gap:8px; overflow:hidden; background:var(--u-surface); color:var(--u-ink); border:1px solid var(--u-line); border-radius:16px; box-shadow:var(--u-shadow); font-size:13px; line-height:1.5; pointer-events:none; }
  .peek[hidden] { display:none; }
  .peek-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; min-width:0; }
  .peek img { display:block; width:100%; max-height:110px; object-fit:cover; border-radius:8px; }
  .peek p.caption { -webkit-line-clamp:2; color:var(--u-muted); font-size:12px; }
  .peek-title { font-size:14px; font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .peek-meta { flex:none; font-size:11px; color:var(--u-muted); white-space:nowrap; }
  .peek ul { margin:0; padding:0; list-style:none; display:grid; gap:4px; }
  .peek li { display:flex; gap:8px; align-items:center; min-width:0; font-size:12.5px; }
  .peek li span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .peek li::before { content:''; flex:none; width:5px; height:5px; border-radius:50%; background:var(--u-faint); }
  .peek li.here::before { background:var(--u-accent); }
  .peek li.more { color:var(--u-muted); }
  .peek li.more::before { visibility:hidden; }
  .peek p { margin:0; font-size:13px; overflow:hidden; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; }
  .empty { font-size:22px; text-align:center; }
  @media (prefers-reduced-motion:reduce) { .block,.tick::before,.part-tick::before,.rail-label { transition:none; } }
  ${POINTS_STYLE}
  /* A small accent tab hanging from the current paragraph's top edge, inside its padding. */
  .points-tab { position:absolute; z-index:1; top:0; right:18px; border-top:0; border-radius:0 0 10px 10px; }
  .reader.scroll .points-tab { top:-28px; right:0; border-top:1.5px solid var(--u-accent); border-radius:999px; }
  .points-box { margin-top:14px; padding:0 16px 14px; border:1px solid var(--u-line); border-radius:12px; background:var(--u-surface); font-size:.92em; cursor:auto; }
  .points-head { padding:8px 0 6px; line-height:1.4; }
  .part-rail { position:absolute; z-index:2; left:max(8px,calc((100vw - 760px) / 2 - 64px)); top:50%; transform:translateY(-50%); display:flex; flex-direction:column; align-items:flex-start; gap:2px; max-height:calc(100vh - 240px); }
  .part-rail[hidden] { display:none; }
  .part-tick { flex:0 1 14px; min-height:4px; width:40px; padding:0; border:0; background:transparent; display:flex; align-items:center; cursor:pointer; }
  .part-tick.heading::before { width:18px; }
  .part-tick:hover::before { width:20px; background:var(--u-ink); }
  .part-tick[aria-current]::before { width:26px; height:3px; background:var(--u-accent); }
  .part-gap { flex:none; height:12px; }
  .part-count { margin-top:8px; font-size:12px; color:var(--u-muted); white-space:nowrap; }
  @media(min-width:741px) { .reader.has-rail .title .section-name { display:none; } .reader.has-rail .title .page-title { font-size:14px; } }
  @media(max-width:740px) { header { padding:10px 8px 10px 16px; } .rail,.rail-label,.peek,.part-rail { display:none !important; } .block { padding:16px 18px; max-height:calc(100vh - 260px); } .stage { padding:calc((100vh - 240px)/2) 16px; } .reader.scroll .stage { padding:24px 16px 56px; } .status { max-width:120px; } }
  @media(max-width:560px) { .auto-next.labeled { width:44px; padding:0; font-size:0; } }
`;
