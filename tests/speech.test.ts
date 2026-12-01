// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeechEngine } from '../src/content/speech';
import { highlightFor, noWordTiming, rankVoices, selectVoice } from '../src/shared/voices';
import { stubUtterances } from './helpers/browser';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('voice ranking', () => {
  const voice = (name: string, lang = 'en-US') =>
    ({ name, voiceURI: name, lang, default: false, localService: true }) as SpeechSynthesisVoice;
  // @feature SPEECH-01
  it('prioritizes language, then neural quality, without mutating the input', () => {
    const voices = [voice('Standard'), voice('Natural', 'fr-FR'), voice('Network'), voice('Enhanced')];
    expect(rankVoices(voices, 'en-US').map(v => v.name)).toEqual(['Enhanced', 'Network', 'Standard', 'Natural']);
    expect(voices[0].name).toBe('Standard');
    expect(selectVoice(voices, 'Standard', 'en-US')?.name).toBe('Standard');
    expect(selectVoice(voices, 'missing', 'en-US')?.name).toBe('Enhanced');
    const edge = [
      voice('Microsoft Ana Online (Natural) - English (United States)'),
      voice('Microsoft Andrew Online (Natural) - English (United States)'),
      voice('Microsoft Aria Online (Natural) - English (United States)'),
      voice('Microsoft David - English (United States)'),
    ];
    expect(rankVoices(edge, 'en-US').map(v => v.name.split(' ')[1])).toEqual(['Aria', 'Andrew', 'David', 'Ana']);
    expect(selectVoice([], '', 'en-US')).toBeUndefined();
  });
  // @feature SPEECH-01
  it("keeps Chrome's natural-sounding Google voices first, flagged as having no word timing", () => {
    const google = (name: string, lang = 'en-US') =>
      ({ ...voice(name, lang), localService: false }) as SpeechSynthesisVoice;
    const chrome = [
      voice('Microsoft David - English (United States)'),
      google('Google US English'),
      google('Google UK English Female', 'en-GB'),
    ];
    expect(rankVoices(chrome, 'en-US').map(v => v.name)).toEqual([
      'Google US English',
      'Microsoft David - English (United States)',
      'Google UK English Female',
    ]);
    expect(chrome.map(voice => noWordTiming(voice))).toEqual([false, true, true]);
    // A voice on the device named Google (Android's) reports its words.
    expect(noWordTiming(voice('Google English'))).toBe(false);
    // Automatic highlights sentences for a voice with no word timing; a pick holds for any voice.
    expect(highlightFor('auto', chrome[1])).toBe('sentence');
    expect(highlightFor('auto', chrome[0])).toBe('word');
    expect(highlightFor('auto', undefined)).toBe('word');
    expect(highlightFor('word', chrome[1])).toBe('word');
    expect(highlightFor('sentence', chrome[0])).toBe('sentence');
    // What reading has shown about a voice outweighs its name.
    expect(noWordTiming(chrome[1], { 'Google US English': true })).toBe(false);
    expect(highlightFor('auto', chrome[0], { [chrome[0].voiceURI]: false })).toBe('sentence');
  });
});

describe('speech cancellation', () => {
  // @feature SPEECH-04
  it('cancels immediately and speaks only the final sentence after rapid hovering', () => {
    vi.useFakeTimers();
    stubUtterances();
    const synth = {
      cancel: vi.fn(),
      getVoices: vi.fn(() => []),
      speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),
    };
    const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
    engine.read('First sentence.', '', 'en-US');
    vi.advanceTimersByTime(100);
    engine.read('Second sentence.', '', 'en-US');
    expect(synth.cancel).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1199);
    expect(synth.speak).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(synth.speak).toHaveBeenCalledOnce();
    expect(synth.speak.mock.calls[0][0].text).toBe('Second sentence.');
    engine.read('Never read this.', '', 'en-US');
    engine.cancel();
    vi.runAllTimers();
    expect(synth.speak).toHaveBeenCalledOnce();
  });
});
