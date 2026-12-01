// The video's captions: the track YouTube's player loaded, or one asked for, with the video's title
// and chapters. Kept for the last few videos, so coming back to the tab is instant.
import { type Chapter, type Cue, parseJson3, videoChapters } from '../map/captions';
import { objectAt } from './inline-json';
import { type AskMessage, CAPTIONS_MESSAGE, type CaptionsMessage } from './youtube-page';

interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
  kind?: string;
}

export interface Captions {
  cues: Cue[];
  automatic: boolean;
  unpunctuated: boolean;
  language: string;
  title: string;
  chapters: Chapter[];
}

/** Captions loaded for the last few videos. The page session ends whenever the panel leaves the tab. */
const loaded = new Map<string, Captions>();

export function keptCaptions(): Captions | undefined {
  const video = new URL(location.href).searchParams.get('v');
  return video ? loaded.get(video) : undefined;
}

export async function loadCaptions(): Promise<Captions | undefined> {
  const video = new URL(location.href).searchParams.get('v');
  if (!video) return undefined;
  const found = await fetchCaptions(video);
  if (found?.cues.length) {
    loaded.set(video, found);
    if (loaded.size > 5) loaded.delete(loaded.keys().next().value!);
  }
  return found;
}

/** The video's caption track as cues: creator captions first, auto-captions otherwise. */
async function fetchCaptions(video: string): Promise<Captions | undefined> {
  const html = await fetch(location.href, { credentials: 'include' }).then(response => response.text());
  const player = jsonAfter(html, 'ytInitialPlayerResponse') as
    | {
        captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
        videoDetails?: { title?: string; shortDescription?: string };
      }
    | undefined;
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  if (!tracks.length) return undefined;
  const base = navigator.language.split('-')[0];
  const track =
    tracks.find(t => t.kind !== 'asr' && t.languageCode?.startsWith(base)) ??
    tracks.find(t => t.kind !== 'asr') ??
    tracks[0];
  const title = player?.videoDetails?.title ?? document.title.replace(/ - YouTube$/, '');
  const chapters = videoChapters(jsonAfter(html, 'ytInitialData'), player?.videoDetails?.shortDescription);
  const read = (reply: { url: string; text: string } | undefined) => {
    if (!reply?.text.trim()) return undefined;
    try {
      const parsed = parseJson3(JSON.parse(reply.text));
      return parsed.cues.length
        ? { ...parsed, language: captionLanguage(reply.url) ?? track.languageCode ?? base, title, chapters }
        : undefined;
    } catch {
      return undefined;
    }
  };
  // 1. Captions the player already loaded (youtube-page.ts keeps a copy).
  const asked = waitForPlayerCaptions(video, 400);
  window.postMessage({ source: CAPTIONS_MESSAGE, type: 'ask', video } satisfies AskMessage, location.origin);
  const kept = read(await asked);
  if (kept) return kept;
  // 2. Asking YouTube directly: it often answers with nothing, since the request lacks the player's token.
  const address = new URL(track.baseUrl, location.origin);
  address.searchParams.set('fmt', 'json3');
  const direct = read({
    url: address.href,
    text: await fetch(address, { credentials: 'include' })
      .then(response => (response.ok ? response.text() : ''))
      .catch(() => ''),
  });
  if (direct) return direct;
  // 3. Have the player load them.
  return read(await captionsThroughPlayer(video));
}

/**
 * The caption language from a caption address: the translation if one was chosen, otherwise the track's.
 * @internal Exported for tests.
 */
export function captionLanguage(url: string): string | undefined {
  try {
    const params = new URL(url, 'https://www.youtube.com').searchParams;
    return params.get('tlang') || params.get('lang') || undefined;
  } catch {
    return undefined;
  }
}

function waitForPlayerCaptions(video: string, timeout: number): Promise<{ url: string; text: string } | undefined> {
  return new Promise(done => {
    const listen = (event: MessageEvent) => {
      const data = event.data as Partial<CaptionsMessage> | undefined;
      if (
        event.source !== window ||
        data?.source !== CAPTIONS_MESSAGE ||
        data.type !== 'captions' ||
        data.video !== video ||
        !data.text
      )
        return;
      finish({ url: data.url ?? '', text: data.text });
    };
    const finish = (reply?: { url: string; text: string }) => {
      window.removeEventListener('message', listen);
      clearTimeout(timer);
      done(reply);
    };
    const timer = setTimeout(finish, timeout);
    window.addEventListener('message', listen);
  });
}

/**
 * Turns captions on so the player loads them, then puts the button back as it was. If captions are
 * already on, they are turned off and on again so the player loads them once more.
 */
async function captionsThroughPlayer(video: string) {
  const button = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
  if (!button) return undefined;
  const wasOn = button.getAttribute('aria-pressed') === 'true';
  const waiting = waitForPlayerCaptions(video, 6000);
  if (wasOn) button.click();
  button.click();
  const reply = await waiting;
  if (!wasOn && button.getAttribute('aria-pressed') === 'true') button.click();
  return reply;
}

/**
 * The JSON object assigned after `marker` in the page source, e.g. `ytInitialPlayerResponse = {...};`.
 * @internal Exported for tests.
 */
export function jsonAfter(source: string, marker: string): unknown {
  const start = valueStart(source, marker);
  if (start === undefined || source[start] !== '{') return undefined;
  return objectAt(source, start);
}

/** Where the value assigned to `marker` starts, after `marker = ` or `marker=`. */
function valueStart(source: string, marker: string): number | undefined {
  for (const assignment of [`${marker} = `, `${marker}=`]) {
    const at = source.indexOf(assignment);
    if (at >= 0) return at + assignment.length;
  }
  return undefined;
}
