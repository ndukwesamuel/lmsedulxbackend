import { Router } from 'express';
import { ResultRelease } from '../models/ResultRelease';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { notify } from '../services/notify';
import { isSchoolTerm } from '../services/terms';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const releases = await ResultRelease.find({ schoolId });
  res.json(releases);
});

// Release a class's results for a term to the parent portal, and notify the
// affected parents that results are now available.
router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term } = req.body ?? {};

  if (!classId || !term) {
    res.status(400).json({ error: 'classId and term are required' });
    return;
  }
  if (!(await isSchoolTerm(schoolId, term))) {
    res.status(400).json({ error: `${term} is not one of the school’s terms` });
    return;
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }

  const existing = await ResultRelease.findOne({ schoolId, classId, term });
  if (existing) {
    res.status(200).json(existing);
    return;
  }

  const release = await ResultRelease.create({
    schoolId,
    classId,
    term,
    releasedBy: req.auth!.userId,
  });

  const students = await Student.find({ schoolId, classId, isActive: true });
  const guardianIds = students
    .map((s) => s.guardianUserId)
    .filter((id): id is NonNullable<typeof id> => Boolean(id));
  await Promise.all(
    guardianIds.map((gid) =>
      notify(schoolId, gid, 'grade_posted', `Results for ${klass.name} — ${term} are now available.`)
    )
  );

  res.status(201).json(release);
});

router.delete('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term } = req.body ?? {};

  if (!classId || !term) {
    res.status(400).json({ error: 'classId and term are required' });
    return;
  }

  await ResultRelease.deleteOne({ schoolId, classId, term });
  res.status(204).end();
});

export default router;
