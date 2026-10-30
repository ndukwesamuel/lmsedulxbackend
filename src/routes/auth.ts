import { Router } from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { School } from '../models/School';
import { PlatformAdmin } from '../models/PlatformAdmin';
import { comparePassword, signToken, signPlatformToken } from '../utils/auth';

const router = Router();

router.post('/login', async (req, res) => {
  const { email, password, schoolId } = req.body ?? {};

  if (!email || !password) {
    res.status(400).json({ error: 'email and password are required' });
    return;
  }

  // Email is only unique per-schoolId (PRD 5), not globally, so a bare
  // email+password login has to consider every account with that email and
  // find the one whose password actually matches — before we know which
  // school, so the tenant-scoping plugin's schoolId requirement can't apply
  // here. This deliberately goes through the raw driver collection (same
  // pattern as the seed script's wipe) instead of weakening that guard for
  // every other query in the app. schoolId is accepted for backward
  // compatibility (narrows the candidate set) but is never trusted on its
  // own — the matched user's own schoolId is what goes in the JWT, never
  // anything the client supplied. Every subsequent request is scoped by
  // that embedded schoolId, not by anything the client sends.
  const filter: Record<string, unknown> = { email: String(email).toLowerCase() };
  // The raw driver does no schema-based casting (unlike Mongoose queries),
  // so a string schoolId has to be cast to ObjectId by hand or it matches
  // nothing against the stored ObjectId field.
  if (schoolId && mongoose.isValidObjectId(schoolId)) {
    filter.schoolId = new mongoose.Types.ObjectId(schoolId);
  }
  const candidates = await User.collection.find(filter).toArray();

  let user: (typeof candidates)[number] | null = null;
  for (const candidate of candidates) {
    if (candidate.isActive === false) continue;
    if (candidate.passwordHash && (await comparePassword(password, candidate.passwordHash))) {
      user = candidate;
      break;
    }
  }

  if (!user) {
    // Not a school user — try Eduxl platform admins (no schoolId), unless
    // the client narrowed the login to a specific school.
    if (!filter.schoolId) {
      const platformAdmin = await PlatformAdmin.findOne({ email: filter.email }).select('+passwordHash');
      if (
        platformAdmin &&
        platformAdmin.isActive !== false &&
        (await comparePassword(password, platformAdmin.passwordHash))
      ) {
        res.json({
          token: signPlatformToken(platformAdmin._id.toString()),
          user: {
            id: platformAdmin._id,
            name: platformAdmin.name,
            email: platformAdmin.email,
            role: 'superadmin',
            schoolId: null,
          },
        });
        return;
      }
    }
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  // Checked only after the password matched, so a suspended school's status
  // isn't revealed to someone guessing credentials.
  const school = await School.findById(user.schoolId).select('isActive').lean();
  if (!school || school.isActive === false) {
    res.status(403).json({ error: "This school's account is suspended. Please contact Eduxl support." });
    return;
  }

  const token = signToken({
    userId: user._id.toString(),
    schoolId: user.schoolId.toString(),
    role: user.role,
  });

  res.json({
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
    },
  });
});

export default router;
