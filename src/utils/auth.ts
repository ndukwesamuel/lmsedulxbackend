import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UserRole } from '../models/User';

const SALT_ROUNDS = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export interface JwtPayload {
  userId: string;
  schoolId: string;
  role: UserRole;
}

// Platform (super admin) tokens carry scope: 'platform' and no schoolId.
// verifyToken rejects them and verifyPlatformToken accepts only them, so a
// school token can never reach /platform and a platform token can never
// reach a school-scoped route.
export interface PlatformJwtPayload {
  platformAdminId: string;
  role: 'superadmin';
  scope: 'platform';
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn } as jwt.SignOptions);
}

export function verifyToken(token: string): JwtPayload {
  const payload = jwt.verify(token, env.jwtSecret) as JwtPayload & { scope?: string };
  if (payload.scope === 'platform' || !payload.schoolId) {
    throw new Error('Not a school-scoped token');
  }
  return payload;
}

export function signPlatformToken(platformAdminId: string): string {
  const payload: PlatformJwtPayload = { platformAdminId, role: 'superadmin', scope: 'platform' };
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn } as jwt.SignOptions);
}

export function verifyPlatformToken(token: string): PlatformJwtPayload {
  const payload = jwt.verify(token, env.jwtSecret) as Partial<PlatformJwtPayload>;
  if (payload.scope !== 'platform' || !payload.platformAdminId) {
    throw new Error('Not a platform token');
  }
  return payload as PlatformJwtPayload;
}
