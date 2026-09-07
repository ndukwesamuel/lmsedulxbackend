import { Router } from 'express';
import { User } from '../models/User';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { hashPassword } from '../utils/auth';

const router = Router();

router.use(authenticate);

// Not in the PRD's endpoint list, but the admin Classes UI needs a way to
// pick teachers for formTeacherId / subjectTeachers — added as the minimal
// extension needed to make that screen functional.
router.get('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { role } = req.query;
  const filter: Record<string, unknown> = { schoolId };
  if (role) filter.role = role;
  const users = await User.find(filter);
  res.json(users);
});

// Also not in the original endpoint list. Section 4.1 says accounts are
// "created by a School Admin (or seeded)" but the MVP never actually built
// that creation path since the seed script covered every account needed.
// Phase 2 (parent portal) requires admins to create teacher and parent
// accounts through the UI, so this is the minimal endpoint for that.
router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { name, email, password, role } = req.body ?? {};

  if (!name || !email || !password || !['teacher', 'parent'].includes(role)) {
    res.status(400).json({ error: 'name, email, password, and role ("teacher" or "parent") are required' });
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await User.create({ schoolId, name, email: String(email).toLowerCase(), passwordHash, role });
  res.status(201).json({ id: user._id, name: user.name, email: user.email, role: user.role });
});

export default router;
