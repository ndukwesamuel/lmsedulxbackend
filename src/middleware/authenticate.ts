import { Request, Response, NextFunction } from 'express';
import { verifyToken, JwtPayload } from '../utils/auth';
import { User } from '../models/User';

export interface AuthedRequest extends Request {
  auth?: JwtPayload;
}

export async function authenticate(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or malformed Authorization header' });
    return;
  }

  const token = header.slice('Bearer '.length);
  let auth: JwtPayload;
  try {
    auth = verifyToken(token);
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  // A removed (deactivated) account loses access immediately, not when its
  // token expires.
  const user = await User.findOne({ _id: auth.userId, schoolId: auth.schoolId }).select('isActive').lean();
  if (!user || user.isActive === false) {
    res.status(401).json({ error: 'Account is no longer active' });
    return;
  }

  req.auth = auth;
  next();
}
