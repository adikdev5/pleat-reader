// Reader view on a YouTube video: the styles that leave only the player on YouTube's page.

export interface YouTubeStrip {
  /** The page's background: the reading theme's, around the video. */
  setBackground(color: string): void;
  /** A small video (a sixth of the window high) or the usual size. */
  setSmall(small: boolean): void;
  /** The small video floats in the top right corner (this high), or sits centered above the text. */
  setCorner(corner: boolean, height?: number): void;
  remove(): void;
}

/**
 * Reader view on a YouTube video: under the Reader, the page keeps only the player, centered below
 * the Reader's header (which sets --pleat-reader-top), about two fifths of the window high. The
 * Reader leaves that space clear and shows the transcript below it. The video can be made small
 * (about a sixth of the window) for more text. Everything else (YouTube's
 * header, title, description, comments, suggestions and chat, and ambient mode's glow) is hidden. Left alone, the player
 * column would widen into the suggestions' place while the picture kept its old size, so the column
 * gets the width of a video that tall (YouTube's ratio variables give the video's shape); theater
 * mode and narrow windows put the player in a full-width container, which gets the same height.
 */
const STRIP = `
  #masthead-container, ytd-masthead { display: none !important; }
  ytd-app { --ytd-masthead-height: 0px !important; }
  ytd-page-manager#page-manager, #page-manager.ytd-app { margin-top: var(--pleat-reader-top, 72px) !important; }
  ytd-watch-flexy #below, ytd-watch-flexy #secondary { display: none !important; }
  /* Ambient mode's glow around the player (YouTube's dark theme) would show through a light Reader. */
  ytd-watch-flexy #cinematics-container, ytd-watch-flexy #cinematics { display: none !important; }
  ytd-watch-flexy #columns { justify-content: center !important; }
  ytd-watch-flexy[is-two-columns_] #primary {
    flex: none !important; margin-inline: auto !important; padding-inline: 0 !important; min-width: 0 !important; max-width: none !important;
    width: min(calc(100vw - 48px), calc(var(--pleat-video-height, 38vh) * var(--ytd-watch-flexy-width-ratio, 16) / var(--ytd-watch-flexy-height-ratio, 9))) !important;
  }
  ytd-watch-flexy[is-two-columns_] #player-container-outer { min-width: 0 !important; max-width: none !important; }
  ytd-watch-flexy[full-bleed-player] #full-bleed-container { height: var(--pleat-video-height, 38vh) !important; min-height: 0 !important; max-height: none !important; }
  html { overflow: hidden !important; }
  /* Small, the video floats in the top right corner, beside the text (the Reader decides when it fits). */
  html[data-pleat-video='corner'] ytd-watch-flexy #columns { justify-content: flex-end !important; max-width: none !important; margin: 0 !important; padding-right: 24px !important; }
  html[data-pleat-video='corner'] ytd-watch-flexy[is-two-columns_] #primary { margin-inline: 0 !important; }
  html[data-pleat-video='corner'] ytd-watch-flexy[full-bleed-player] #full-bleed-container { width: calc(var(--pleat-video-height, 38vh) * 16 / 9) !important; margin: 0 24px 0 auto !important; }
`;

export function stripYouTube(): YouTubeStrip {
  const style = document.createElement('style');
  style.dataset.pleatUi = '';
  style.textContent = STRIP;
  document.head.append(style);
  let isSmall = false;
  // The player sizes its picture when the window resizes; the strip changes its size without one.
  dispatchEvent(new Event('resize'));
  return {
    setBackground(color) {
      style.textContent = `${STRIP} html, body, ytd-app, ytd-watch-flexy { background: ${color} !important; }`;
    },
    setSmall(small) {
      isSmall = small;
      document.documentElement.style.setProperty('--pleat-video-height', small ? '17vh' : '38vh');
      dispatchEvent(new Event('resize'));
    },
    setCorner(corner, height) {
      const root = document.documentElement;
      if (corner) root.dataset.pleatVideo = 'corner';
      else delete root.dataset.pleatVideo;
      root.style.setProperty('--pleat-video-height', corner && height ? `${height}px` : isSmall ? '17vh' : '38vh');
      dispatchEvent(new Event('resize'));
    },
    remove() {
      style.remove();
      document.documentElement.style.removeProperty('--pleat-video-height');
      delete document.documentElement.dataset.pleatVideo;
      dispatchEvent(new Event('resize'));
    },
  };
}
