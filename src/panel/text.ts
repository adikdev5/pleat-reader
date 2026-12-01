// The side panel's wording for AI: why it cannot run, what went wrong, and the Points answer
// sent to the page.
import type { AiErrorCode, PointsResult, Unavailable } from '../ai';
import { aiName, TheAi, theAi } from '../shared/ai-name';
import type { PointsReply } from '../shared/messages';

/** Why Split with AI can't run right now, in the panel's words. */
export function unavailableText(reason: Unavailable): string {
  switch (reason) {
    case 'off':
      return `${aiName} is off. Turn it on in Reading settings.`;
    case 'no-key':
      return `Add your Gemini key in Reading settings → ${aiName}.`;
    case 'device-no-browser-support':
      return `This browser doesn’t have on-device ${aiName}. Try the latest Chrome on a computer (version 138 or later), or use your own Gemini key in Reading settings.`;
    case 'device-language':
      return `On-device ${aiName} doesn’t support this page’s language yet. You can use your own Gemini key instead.`;
    case 'device-unsupported':
      return `Chrome can’t run on-device ${aiName} on this computer. It needs enough memory and free disk space, and may be turned off by your organization. You can use your own Gemini key instead.`;
    case 'device-downloadable':
      return `Chrome needs to download its on-device model first. Click Split with ${aiName} to start; Wi-Fi recommended.`;
    case 'device-downloading':
      return 'Chrome is still downloading its on-device model. Try again in a few minutes.';
    case 'excluded-site':
      return `Pleat Reader doesn’t split private sites by itself. Click Split with ${aiName} to do it now.`;
    case 'empty':
      return 'There’s no text to split on this page.';
    case 'short-sections':
      return `Every section on this page is already short, so ${aiName} has no parts to add.`;
    default:
      return `${aiName} isn’t set to run here.`;
  }
}

/** What went wrong while splitting. The Contents list is always left as it was. */
export function errorText(code: AiErrorCode | 'cancelled' | 'timeout' | 'no-change'): string {
  switch (code) {
    case 'bad-key':
      return `Gemini didn’t accept your key. Check it in Reading settings → ${aiName}.`;
    case 'rate-limit':
      return 'Your Gemini key has hit its limit for now. Try again later.';
    case 'network':
      return 'Couldn’t reach Gemini. Check your connection.';
    case 'timeout':
      return `${TheAi} took too long. Try again, or try a shorter page.`;
    case 'too-long':
      return `This page is too long for ${theAi} to read.`;
    case 'bad-output':
      return `${TheAi}’s answer couldn’t be used for this page.`;
    case 'no-change':
      return `${TheAi} found no better parts than the ones you have. Try again, or use your own Gemini key.`;
    case 'unavailable':
      return `On-device ${aiName} couldn’t start. Try again, or use your own Gemini key.`;
    default:
      return 'Something went wrong. Your Contents are unchanged.';
  }
}

/** A Points answer for the page, in the page's words; undefined when it was cancelled. */
export function pointsReply(result: PointsResult): PointsReply | undefined {
  if ('points' in result) return { state: 'done', points: result.points, where: result.where };
  if ('unavailable' in result)
    return { state: 'failed', message: unavailableText(result.unavailable), everywhere: true };
  switch (result.error) {
    case 'cancelled':
      return undefined;
    case 'too-short':
      return { state: 'short', message: 'This paragraph is already short, so it stays as written.' };
    case 'one-point':
      return { state: 'short', message: 'This paragraph makes one point, so it stays as written.' };
    case 'bad-output':
      return {
        state: 'failed',
        message: `${TheAi} couldn’t make points that keep every sentence and number${result.detail ? ` (${result.detail})` : ''}, so the paragraph stays as written.`,
      };
    case 'too-long':
      return { state: 'failed', message: 'This block is too long for points.' };
    case 'timeout':
      return { state: 'failed', message: `${TheAi} took too long. Try again.` };
    case 'bad-key':
    case 'rate-limit':
    case 'network':
    case 'unavailable':
      return { state: 'failed', message: errorText(result.error), everywhere: true };
    default:
      return { state: 'failed', message: 'Something went wrong. The paragraph is unchanged.' };
  }
}
