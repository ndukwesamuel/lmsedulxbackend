import { Router } from 'express';
import { Class } from '../models/Class';
import { User } from '../models/User';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { parseClassSubjects } from '../services/classSubjects';
import { getCurrentTerm } from '../services/terms';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;

  // Teachers only see classes they're attached to (as form teacher or
  // subject teacher); admins see every class in the school.
  const filter: Record<string, unknown> = { schoolId };
  if (req.auth!.role === 'teacher') {
    filter.$or = [{ formTeacherId: req.auth!.userId }, { 'subjects.teacherId': req.auth!.userId }];
  }

  const classes = await Class.find(filter);
  res.json(classes);
});

router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { name, term, formTeacherId, subjects } = req.body ?? {};

  if (!name || !formTeacherId) {
    res.status(400).json({ error: 'name and formTeacherId are required' });
    return;
  }

  const parsed = await parseClassSubjects(schoolId, subjects);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const klass = await Class.create({
    schoolId,
    name,
    term: term || (await getCurrentTerm(schoolId)),
    formTeacherId,
    subjects: parsed.subjects,
  });

  res.status(201).json(klass);
});

// Replace the class's subject list: [{ subjectId, teacherId? }]. A subject
// with no teacher is taught and graded by the form teacher.
router.put('/:id/subjects', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;

  const parsed = await parseClassSubjects(schoolId, req.body?.subjects ?? []);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const klass = await Class.findOneAndUpdate(
    { _id: req.params.id, schoolId },
    { $set: { subjects: parsed.subjects } },
    { new: true }
  );
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }

  res.json(klass);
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
