import { Request, Response, NextFunction } from 'express';

// Minimal in-memory sliding-window limiter for the public, unauthenticated
// application form — good enough to blunt casual abuse on a single-instance
// deployment. Not distributed; resets on redeploy. Not intended for any
// route that's actually authenticated (those don't need this).
export function rateLimit(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();

  return function (req: Request, res: Response, next: NextFunction): void {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const timestamps = (hits.get(key) ?? []).filter((t) => now - t < windowMs);

    if (timestamps.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests — please try again later.' });
      return;
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}
