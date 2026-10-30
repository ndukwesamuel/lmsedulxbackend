import { Request, Response, NextFunction } from 'express';
import { verifyToken, verifyPlatformToken, JwtPayload, PlatformJwtPayload } from '../utils/auth';
import { User } from '../models/User';
import { School } from '../models/School';
import { PlatformAdmin } from '../models/PlatformAdmin';

export interface AuthedRequest extends Request {
  auth?: JwtPayload;
}

export interface PlatformRequest extends Request {
  platformAuth?: PlatformJwtPayload;
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}

export async function authenticate(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing or malformed Authorization header' });
    return;
  }

  let auth: JwtPayload;
  try {
    // Also rejects platform (super admin) tokens: school routes need a schoolId.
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

  // Same for a school suspended by a platform admin. Only an explicit false
  // suspends, so schools created before isActive existed count as active.
  const school = await School.findById(auth.schoolId).select('isActive').lean();
  if (!school || school.isActive === false) {
    res.status(403).json({ error: "This school's account is suspended" });
    return;
  }

  req.auth = auth;
  next();
}

export async function authenticatePlatform(req: PlatformRequest, res: Response, next: NextFunction): Promise<void> {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing or malformed Authorization header' });
    return;
  }

  let auth: PlatformJwtPayload;
  try {
    auth = verifyPlatformToken(token);
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  const admin = await PlatformAdmin.findById(auth.platformAdminId).select('isActive').lean();
  if (!admin || admin.isActive === false) {
    res.status(401).json({ error: 'Account is no longer active' });
    return;
  }

  req.platformAuth = auth;
  next();
}
