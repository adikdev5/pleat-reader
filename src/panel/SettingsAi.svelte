<script lang="ts">
  // The AI that splits pages and makes Points: on this device, the reader's Gemini key, or none.
  import { type AiSettings, type Availability, GEMINI_ORIGIN, onDeviceProvider } from '../ai';
  import { aiName } from '../shared/ai-name';

  interface Props {
    ai: AiSettings;
    language: string;
    saveAi: (patch: Partial<AiSettings>) => Promise<void>;
  }
  let { ai, language, saveAi }: Props = $props();

  /** Whether the on-device model can run here, in the panel's words. */
  const DEVICE_NOTES: Record<Availability | 'checking', string> = {
    available: 'Free and private. Ready on this computer.',
    downloadable: 'Free and private. Needs a one-time download the first time you split; Wi-Fi recommended.',
    downloading: 'Free and private. Chrome is downloading the model.',
    checking: 'Free and private. Needs a recent Chrome.',
    'no-browser-support': 'Not in this browser. Needs the latest Chrome on a computer (138 or later).',
    'unsupported-language': "Not available for this page's language yet.",
    unavailable: "Chrome can't run it on this computer.",
  };

  let keyDraft = $state('');
  let keyMessage = $state('');
  let device = $state<Availability | 'checking'>('checking');

  async function saveKey() {
    const key = keyDraft.trim();
    if (!key) {
      keyMessage = 'Paste your key first.';
      return;
    }
    try {
      // Only now does Pleat Reader ask to reach Google, and only Google's AI address.
      const granted = await chrome.permissions.request({
        origins: [GEMINI_ORIGIN],
      });
      if (!granted) {
        keyMessage = "Allow access to Google's AI service to use your key.";
        return;
      }
      await saveAi({ geminiKey: key, provider: 'gemini' });
      keyDraft = '';
      keyMessage = 'Key saved.';
    } catch {
      keyMessage = 'Could not save the key. Please try again.';
    }
  }

  // The answer depends on the page's language, so it is asked again when that changes.
  $effect(() => {
    device = 'checking';
    void onDeviceProvider()
      .availability(language)
      .then(result => {
        device = result;
      });
  });
</script>

<span class="note">Splits long pages into parts and makes Points.</span>
<fieldset>
  <legend class="label">{aiName === 'Gemini' ? 'Where Gemini runs' : 'Which AI'}</legend>
  <label class="radio">
    <input type="radio" name="ai" checked={ai.provider === 'device'} onchange={() => saveAi({ provider: 'device' })} />
    <span><span>On this device</span><span class="note">{DEVICE_NOTES[device]}</span></span>
  </label>
  <label class="radio">
    <input type="radio" name="ai" checked={ai.provider === 'gemini'} onchange={() => saveAi({ provider: 'gemini' })} />
    <span>
      <span>Your Gemini key</span><span class="note">
        Text goes to Google. The free tier may use it to improve Google's products.
      </span>
    </span>
  </label>
  {#if ai.provider === 'gemini'}
    <div class="key">
      <label class="label" for="gemini-key">{ai.geminiKey ? 'Replace your key' : 'Your key'}</label>
      <div class="key-row">
        <input
          id="gemini-key"
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder={ai.geminiKey ? 'Key saved' : 'Paste a Google AI Studio key'}
          bind:value={keyDraft}
          onkeydown={event => {
            if (event.key === 'Enter') void saveKey();
          }}
        />
        <button type="button" class="pill" onclick={saveKey}>Save</button>
      </div>
      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
        Get a free key from Google AI Studio
      </a>
      {#if keyMessage}<span class="note" role="status">{keyMessage}</span>{/if}
      {#if ai.geminiKey}<button type="button" class="link" onclick={() => saveAi({ geminiKey: '' })}>
          Remove saved key
        </button>{/if}
    </div>
  {/if}
  <label class="radio">
    <input type="radio" name="ai" checked={ai.provider === 'off'} onchange={() => saveAi({ provider: 'off' })} />
    <span>
      <span>Off</span><span class="note">Contents uses headings and paragraphs only, and Points is hidden.</span>
    </span>
  </label>
</fieldset>
<div class="row">
  <span class="label" id="auto-label">Use {aiName} parts without asking</span>
  <button
    type="button"
    class="switch"
    role="switch"
    aria-labelledby="auto-label"
    aria-checked={ai.autoApply}
    disabled={ai.provider === 'off'}
    onclick={() => saveAi({ autoApply: !ai.autoApply })}
  ></button>
</div>
<p class="note">
  When on, pages with no headings or long sections are split as they open. Never on webmail, documents or other private
  sites.
</p>
<p class="note">
  {aiName} also makes <b>Points</b> in Read on page and Reader view: a paragraph as bullets, one per term or point, in its
  own words. Only when you ask, and the page's text is never changed.
</p>

<style>
  p.note {
    margin: 0;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  legend {
    padding: 0 4px;
    margin-bottom: 6px;
  }
  .radio {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--u-surface);
    box-shadow: inset 0 0 0 1px var(--u-line);
    cursor: pointer;
  }
  .radio:has(input:checked) {
    box-shadow: inset 0 0 0 1.5px var(--u-accent);
  }
  .radio input {
    margin: 2px 0 0;
    accent-color: var(--u-accent);
    width: 16px;
    height: 16px;
  }
  .radio > span {
    display: grid;
    gap: 2px;
  }
  .key {
    display: grid;
    gap: 6px;
    padding: 2px 4px 6px 38px;
  }
  .key a {
    color: var(--u-accent);
    font-size: 12px;
  }
  .key-row {
    display: flex;
    gap: 6px;
  }
  .key-row input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 10px;
    border: 1px solid var(--u-line);
    border-radius: 10px;
    background: var(--u-bg);
    color: var(--u-ink);
  }
  .link {
    justify-self: start;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--u-accent);
    text-decoration: underline;
    text-underline-offset: 3px;
    font-size: 12px;
    cursor: pointer;
  }
</style>
