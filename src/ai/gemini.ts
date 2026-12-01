// The user's own Google AI Studio key. Text goes to Google; the free tier may use it to improve
// Google's products, which the settings screen says before the key is saved.
import { AiError, type AiProvider, type RefineRequest } from './types';

const GEMINI_MODEL = 'gemini-flash-lite-latest';
export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com/*';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

export function geminiProvider(key: string, fetcher: typeof fetch = (...args) => fetch(...args)): AiProvider {
  return {
    id: 'gemini',
    where: 'cloud',
    async availability() {
      return key ? 'available' : 'unavailable';
    },
    async refine(request: RefineRequest, signal) {
      let response: Response;
      try {
        response = await fetcher(ENDPOINT, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: request.system }] },
            contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: toGeminiSchema(request.schema),
              temperature: 0.2,
            },
          }),
        });
      } catch (error) {
        if (signal.aborted) throw error;
        throw new AiError('network', 'Could not reach Gemini. Check the connection.');
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        if (response.status === 429)
          throw new AiError('rate-limit', 'Gemini says this key has hit its limit. Try again later.');
        if (
          response.status === 401 ||
          response.status === 403 ||
          (response.status === 400 && /api[_ ]?key/i.test(detail))
        )
          throw new AiError('bad-key', 'Gemini did not accept this key.');
        if (response.status === 400 && /token|too long|exceeds/i.test(detail))
          throw new AiError('too-long', 'The page is too long for one Gemini request.');
        throw new AiError('failed', `Gemini returned ${response.status}: ${detail.slice(0, 500)}`);
      }
      const data = (await response.json().catch(() => null)) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      } | null;
      const text = data?.candidates?.[0]?.content?.parts?.map(part => part.text ?? '').join('');
      if (!text) throw new AiError('bad-output', 'Gemini returned no answer.');
      try {
        return JSON.parse(text);
      } catch {
        throw new AiError('bad-output', `Gemini did not reply with JSON: ${text.slice(0, 2000)}`);
      }
    },
  };
}

/** Gemini's responseSchema uses OpenAPI type names (OBJECT, STRING, …). */
function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [
      key,
      key === 'type' && typeof value === 'string'
        ? value.toUpperCase()
        : key === 'properties'
          ? Object.fromEntries(Object.entries(value as object).map(([name, field]) => [name, toGeminiSchema(field)]))
          : toGeminiSchema(value),
    ]),
  );
}
