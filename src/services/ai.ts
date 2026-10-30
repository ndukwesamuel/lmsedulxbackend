// Text chat through OpenRouter's OpenAI-compatible endpoint — the same
// provider the Eduxl app uses. Only the help assistant calls this.
//
//   OPENROUTER_API_KEY  required; without it the assistant is switched off
//   OPENROUTER_MODEL    optional; defaults to the free MiniMax model

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'minimax/minimax-m3:free';
const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class AIUnavailableError extends Error {}

export function isAIConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Returns the model's reply. Retries rate limits, server errors, timeouts
 * and the empty 200 replies free models sometimes give; throws
 * AIUnavailableError if no answer comes back.
 */
export async function chat(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new AIUnavailableError('OPENROUTER_API_KEY is not set');

  const body = JSON.stringify({
    model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
    messages,
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 500,
  });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SMIS Help' },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (res.ok) {
        const data: any = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        const text = typeof content === 'string' ? content.trim() : '';
        if (text) return text;
      } else if (!RETRYABLE_STATUS.has(res.status)) {
        const detail = (await res.text()).slice(0, 300);
        throw new AIUnavailableError(`OpenRouter ${res.status}: ${detail}`);
      }
    } catch (err) {
      if (err instanceof AIUnavailableError) throw err;
      // Network error or timeout — retry below.
    }
    if (attempt < MAX_ATTEMPTS) await sleep(attempt * 1000);
  }

  throw new AIUnavailableError('No answer from the AI model after retries');
}
