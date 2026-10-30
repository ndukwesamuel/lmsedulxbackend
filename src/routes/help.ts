import { Router } from 'express';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { AIKeyRejectedError, AIUnavailableError, chat, ChatMessage, isAIConfigured } from '../services/ai';
import { buildHelpSystemPrompt, HELP_PAGES, HelpPage } from '../services/helpGuides';

const router = Router();

router.use(authenticate);

const MAX_QUESTION = 500;
const MAX_HISTORY = 10;
const MAX_HISTORY_MESSAGE = 2000;
const MAX_FACTS = 10;
const MAX_FACT = 200;

// Each question costs AI usage, so cap it per user (not per IP — a whole
// school often shares one connection). In-memory; resets on redeploy.
const QUESTIONS_PER_WINDOW = 20;
const WINDOW_MS = 10 * 60 * 1000;
const asked = new Map<string, number[]>();

function overLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (asked.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= QUESTIONS_PER_WINDOW) {
    asked.set(userId, recent);
    return true;
  }
  recent.push(now);
  asked.set(userId, recent);
  return false;
}

// Ask the help assistant about the screen the user is on.
// Body: { page, question, history?: [{ role: 'user'|'assistant', content }], facts?: string[] }
// `facts` are short notes about what the screen shows (e.g. "This class has
// no subjects yet") — never student names, scores or contact details.
router.post('/ask', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const { page, question, history, facts } = req.body ?? {};

  if (!HELP_PAGES.includes(page)) {
    res.status(400).json({ error: `page must be one of: ${HELP_PAGES.join(', ')}` });
    return;
  }
  if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION) {
    res.status(400).json({ error: `question must be 1-${MAX_QUESTION} characters` });
    return;
  }
  const historyOk =
    history === undefined ||
    (Array.isArray(history) &&
      history.length <= MAX_HISTORY &&
      history.every(
        (m) =>
          (m?.role === 'user' || m?.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.length <= MAX_HISTORY_MESSAGE
      ));
  if (!historyOk) {
    res.status(400).json({ error: `history must be up to ${MAX_HISTORY} earlier messages` });
    return;
  }
  const factsOk =
    facts === undefined ||
    (Array.isArray(facts) && facts.length <= MAX_FACTS && facts.every((f) => typeof f === 'string' && f.length <= MAX_FACT));
  if (!factsOk) {
    res.status(400).json({ error: 'facts must be a short list of short notes' });
    return;
  }

  if (!isAIConfigured()) {
    res.status(503).json({ error: 'The help assistant is not switched on yet. Ask the Eduxl team to set it up.' });
    return;
  }
  if (overLimit(req.auth!.userId)) {
    res.status(429).json({ error: 'You have asked a lot of questions in a short time. Please wait a few minutes and try again.' });
    return;
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: buildHelpSystemPrompt(page as HelpPage, req.auth!.role, facts ?? []) },
    ...((history ?? []) as ChatMessage[]).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: question.trim() },
  ];

  try {
    const answer = await chat(messages);
    res.json({ answer });
  } catch (err) {
    if (err instanceof AIKeyRejectedError) {
      console.error('[help] AI key rejected:', err.message);
      res.status(503).json({ error: 'The help assistant is not set up correctly. Please tell the Eduxl team.' });
      return;
    }
    if (err instanceof AIUnavailableError) {
      console.error('[help] AI unavailable:', err.message);
      res.status(503).json({ error: 'The help assistant is busy right now. Please try again in a minute.' });
      return;
    }
    throw err;
  }
});

export default router;
