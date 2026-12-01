// Choosing a voice for read aloud: the best one for the language, and whether a voice says which
// word it is on.

type Voice = Pick<SpeechSynthesisVoice, 'name' | 'voiceURI' | 'lang' | 'default' | 'localService'>;

/** What reading has shown about voices, by voice URI: true if it sends word events, false if not. */
export type WordTiming = Record<string, boolean>;

// Child and novelty voices (Edge's Ana/Maisie, macOS effects) are poor automatic picks.
const UNSUITABLE =
  /\b(ana|maisie|junior|albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
// Well-known adult voices, best first, so ties don't fall back to alphabetical order.
const PREFERRED = [
  'aria',
  'jenny',
  'ava',
  'andrew',
  'emma',
  'brian',
  'sonia',
  'ryan',
  'google us english',
  'google uk english female',
  'samantha',
  'daniel',
];

/** Where read aloud saves what it learns about voices, for every page and the side panel. */
export const WORD_TIMING_KEY = 'voiceWordTiming';

/** A voice that sends no word events, so a word highlight can only estimate where it is. What reading
 * has shown about a voice decides; before that, Chrome's network Google voices are known to send none. */
export const noWordTiming = (voice: Voice, learned: WordTiming = {}) =>
  voice.voiceURI in learned ? !learned[voice.voiceURI] : !voice.localService && /^google\b/i.test(voice.name);

/** How read aloud marks its place with this voice: as chosen, or for Automatic, by sentence when the
 * voice can't say which word it is on. */
export function highlightFor(
  mode: 'auto' | 'word' | 'sentence',
  voice: Voice | undefined,
  learned: WordTiming = {},
): 'word' | 'sentence' {
  return mode !== 'auto' ? mode : voice && noWordTiming(voice, learned) ? 'sentence' : 'word';
}

export function rankVoices<T extends Voice>(voices: readonly T[], language = navigator.language): T[] {
  const locale = language.toLowerCase().replaceAll('_', '-');
  const base = locale.split('-')[0];
  const score = (voice: T) => {
    const lang = voice.lang.toLowerCase().replaceAll('_', '-');
    const quality = /natural|neural|network|premium|enhanced/i.test(`${voice.name} ${voice.voiceURI}`) ? 100 : 0;
    const name = voice.name.toLowerCase();
    const rank = PREFERRED.findIndex(p => new RegExp(`\\b${p}\\b`).test(name));
    // Correct language comes first; quality ranks voices within that language.
    return (
      (lang === locale ? 1000 : lang.split('-')[0] === base ? 800 : 0) +
      quality +
      (rank >= 0 ? 50 - rank : 0) -
      (UNSUITABLE.test(name) ? 150 : 0) +
      (!voice.localService ? 10 : 0) +
      (voice.default ? 1 : 0)
    );
  };
  return voices
    .filter(v => Boolean(v.voiceURI && v.name))
    .slice()
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

export function selectVoice(voices: SpeechSynthesisVoice[], uri: string, language: string) {
  return voices.find(v => v.voiceURI === uri) ?? rankVoices(voices, language)[0];
}
