import { Router } from 'express';
import { Class } from '../models/Class';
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

export default router;
