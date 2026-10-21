import { Router } from 'express';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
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
  // $ne: false rather than true so accounts created before isActive existed still show.
  const filter: Record<string, unknown> = { schoolId, isActive: { $ne: false } };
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

  const normalizedEmail = String(email).toLowerCase();
  const passwordHash = await hashPassword(password);

  // Email is unique per school, so a removed account still holds its email.
  // Re-adding that email reactivates the old account instead of failing.
  const existing = await User.findOne({ schoolId, email: normalizedEmail });
  if (existing) {
    if (existing.isActive !== false || existing.role === 'admin') {
      res.status(409).json({ error: 'An account with that email already exists' });
      return;
    }
    existing.set({ name, passwordHash, role, isActive: true });
    await existing.save();
    res.status(201).json({ id: existing._id, name: existing.name, email: existing.email, role: existing.role });
    return;
  }

  const user = await User.create({ schoolId, name, email: normalizedEmail, passwordHash, role });
  res.status(201).json({ id: user._id, name: user.name, email: user.email, role: user.role });
});

// Soft delete for teacher and parent accounts. Admin accounts can't be removed here.
router.delete('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const user = await User.findOne({ _id: req.params.id, schoolId, isActive: { $ne: false } });

  if (!user || !['teacher', 'parent'].includes(user.role)) {
    res.status(404).json({ error: 'Teacher or parent not found' });
    return;
  }

  if (user.role === 'teacher') {
    // A class must always have a form teacher, so make the admin reassign first.
    const formClasses = await Class.find({ schoolId, formTeacherId: user._id });
    if (formClasses.length > 0) {
      res.status(409).json({
        error: `${user.name} is form teacher of ${formClasses.map((c) => c.name).join(', ')}. Assign another form teacher first.`,
      });
      return;
    }
    await Class.updateMany({ schoolId }, { $pull: { subjectTeachers: { teacherId: user._id } } });
  } else {
    await Student.updateMany({ schoolId, guardianUserId: user._id }, { $unset: { guardianUserId: 1 } });
  }

  user.isActive = false;
  await user.save();
  res.json({ id: user._id, name: user.name, email: user.email, role: user.role, isActive: false });
});

export default router;
