// The voices Read aloud can choose from, and which of them send word timing. Make one while a component
// starts: it follows Chrome's voice list and the stored word timing until the component goes.
import { rankVoices, WORD_TIMING_KEY, type WordTiming } from '../shared/voices';

export class Voices {
  /** Voices for the page's language first. Chrome fills the list in after the panel opens. */
  list = $state.raw<SpeechSynthesisVoice[]>([]);
  /**
   * Which voices send word timing. A voice's name can't say, so reading learns it and saves it for the
   * panel too. Chrome's Google voices send none.
   */
  learned = $state.raw<WordTiming>({});

  constructor(language: () => string) {
    $effect(() => {
      const refresh = () => {
        const ranked = rankVoices(speechSynthesis.getVoices(), language());
        // Chrome can list a voice twice.
        this.list = ranked.filter(
          (voice, index) => ranked.findIndex(other => other.voiceURI === voice.voiceURI) === index,
        );
      };
      refresh();
      speechSynthesis.addEventListener('voiceschanged', refresh);
      return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
    });
    $effect(() => {
      void chrome.storage.local
        .get({ [WORD_TIMING_KEY]: {} })
        .then(data => {
          this.learned = data[WORD_TIMING_KEY] as WordTiming;
        })
        .catch(() => {});
      const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === 'local' && changes[WORD_TIMING_KEY])
          this.learned = (changes[WORD_TIMING_KEY].newValue as WordTiming | undefined) ?? {};
      };
      chrome.storage.onChanged.addListener(changed);
      return () => chrome.storage.onChanged.removeListener(changed);
    });
  }

  /** The voice that will read: the one chosen, or Automatic's pick. */
  speaking(voiceURI: string): SpeechSynthesisVoice | undefined {
    return this.list.find(voice => voice.voiceURI === voiceURI) ?? this.list[0];
  }
}
