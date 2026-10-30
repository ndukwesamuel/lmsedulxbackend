// Text chat through OpenRouter's OpenAI-compatible endpoint — the same
// provider the Eduxl app uses. Only the help assistant calls this.
//
//   OPENROUTER_API_KEY  required; without it the assistant is switched off
//   OPENROUTER_MODEL    optional; one model id, or several separated by
//                       commas to try in order (e.g. "a:free,b:free,paid-c")
//
// Free models come and go on OpenRouter without notice (minimax-m3:free was
// pulled in Oct 2026, and Inkling's free tier was limited to coding tools),
// so we keep a list and fall through to the next model when one is missing,
// refuses us, or keeps failing.

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
];
const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504]);
// The key itself is bad or out of credit — no other model will work either.
// (403 is not here: OpenRouter also uses it to refuse one model's free tier.)
const KEY_REJECTED_STATUS = new Set([401, 402]);
const ATTEMPTS_PER_MODEL = 2;
const TIMEOUT_MS = 30_000;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class AIUnavailableError extends Error {}
/** The API key is wrong, revoked or out of credit — needs fixing on the server. */
export class AIKeyRejectedError extends AIUnavailableError {}

export function isAIConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

export function configuredModels(): string[] {
  const fromEnv = (process.env.OPENROUTER_MODEL ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return fromEnv.length > 0 ? fromEnv : DEFAULT_MODELS;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Returns the model's reply, trying each configured model in turn. Retries
 * rate limits, server errors, timeouts and the empty 200 replies free models
 * sometimes give; throws AIUnavailableError if no model answers.
 */
export async function chat(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new AIUnavailableError('OPENROUTER_API_KEY is not set');

  const failures: string[] = [];

  for (const model of configuredModels()) {
    const body = JSON.stringify({
      model,
      messages,
      temperature: options.temperature ?? 0.3,
      max_tokens: options.maxTokens ?? 500,
      // Several free models "think" first by default, which is slow and can
      // use up max_tokens before any answer is written.
      reasoning: { enabled: false },
    });

    for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
      let res: Response;
      try {
        res = await fetch(OPENROUTER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SMIS Help' },
          body,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        failures.push(`${model}: ${err instanceof Error ? err.message : 'network error'}`);
        if (attempt < ATTEMPTS_PER_MODEL) await sleep(attempt * 1000);
        continue;
      }

      if (res.ok) {
        const data: any = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        const text = typeof content === 'string' ? content.trim() : '';
        if (text) return text;
        failures.push(`${model}: empty reply`);
      } else {
        const detail = (await res.text()).slice(0, 200);
        failures.push(`${model}: ${res.status} ${detail}`);
        if (KEY_REJECTED_STATUS.has(res.status)) throw new AIKeyRejectedError(failures.join(' | '));
        // e.g. 400/404 "model not found", 403 free tier refused — move on.
        if (!RETRYABLE_STATUS.has(res.status)) break;
      }
      if (attempt < ATTEMPTS_PER_MODEL) await sleep(attempt * 1000);
    }
  }

  throw new AIUnavailableError(failures.join(' | '));
}
