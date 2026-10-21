import { Router } from 'express';
import { Class } from '../models/Class';
import { User } from '../models/User';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;

  // Teachers only see classes they're attached to (as form teacher or
  // subject teacher); admins see every class in the school.
  const filter: Record<string, unknown> = { schoolId };
  if (req.auth!.role === 'teacher') {
    filter.$or = [{ formTeacherId: req.auth!.userId }, { 'subjectTeachers.teacherId': req.auth!.userId }];
  }

  const classes = await Class.find(filter);
  res.json(classes);
});

router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { name, term, formTeacherId, subjectTeachers } = req.body ?? {};

  if (!name || !term || !formTeacherId) {
    res.status(400).json({ error: 'name, term, and formTeacherId are required' });
    return;
  }

  const klass = await Class.create({
    schoolId,
    name,
    term,
    formTeacherId,
    subjectTeachers: subjectTeachers ?? [],
  });

  res.status(201).json(klass);
});

// Minimal edit path: lets an admin hand a class to another form teacher,
// which is required before the current one can be removed.
router.patch('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { formTeacherId } = req.body ?? {};

  if (!formTeacherId) {
    res.status(400).json({ error: 'formTeacherId is required' });
    return;
  }

  const teacher = await User.findOne({ _id: formTeacherId, schoolId, role: 'teacher', isActive: { $ne: false } });
  if (!teacher) {
    res.status(400).json({ error: 'formTeacherId must be an active teacher in this school' });
    return;
  }

  const klass = await Class.findOneAndUpdate({ _id: req.params.id, schoolId }, { $set: { formTeacherId } }, { new: true });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }

  res.json(klass);
});

export default router;
