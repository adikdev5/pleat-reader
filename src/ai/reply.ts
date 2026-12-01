// Models often wrap JSON in a Markdown code fence, even when asked not to.

/**
 * A model's answer as data. A string is parsed as JSON, also inside a ```json fence; anything else
 * is already data. Throws if the string isn't JSON.
 */
export function parseReply(reply: unknown): unknown {
  if (typeof reply !== 'string') return reply;
  // startsWith and endsWith rather than a pattern: a fence pattern with \s* backtracks for a long
  // time on a reply ending in many spaces.
  let text = reply.trim();
  if (text.startsWith('```')) text = text.slice(3).replace(/^json/, '');
  if (text.endsWith('```')) text = text.slice(0, -3);
  return JSON.parse(text);
}
