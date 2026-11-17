import { Router } from 'express';
import { Types } from 'mongoose';
import { ResultRelease } from '../models/ResultRelease';
import { Class } from '../models/Class';
import { Student, IStudent } from '../models/Student';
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

/** Checks the held-back list is a list of pupils in this class. */
async function parseWithheld(
  schoolId: string,
  classId: string,
  input: unknown
): Promise<{ ids: Types.ObjectId[] } | { error: string }> {
  if (input === undefined) return { ids: [] };
  if (!Array.isArray(input) || input.some((id) => typeof id !== 'string' || !Types.ObjectId.isValid(id))) {
    return { error: 'withheldStudentIds must be a list of student ids' };
  }
  const unique = [...new Set(input as string[])];
  const count = await Student.countDocuments({ schoolId, classId, _id: { $in: unique } });
  if (count !== unique.length) return { error: 'Every held-back pupil must be in this class' };
  return { ids: unique.map((id) => new Types.ObjectId(id)) };
}

async function notifyAvailable(schoolId: string, students: IStudent[], className: string, term: string) {
  await Promise.all(
    students
      .filter((s) => s.guardianUserId)
      .map((s) => notify(schoolId, s.guardianUserId!, 'grade_posted', `Results for ${s.name} — ${className}, ${term} are now available.`))
  );
}

// Release a class's results for a term to the parent portal, optionally
// holding back some pupils (withheldStudentIds), and notify the parents
// whose children's results are now available.
router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term, withheldStudentIds } = req.body ?? {};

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

  const withheld = await parseWithheld(schoolId, classId, withheldStudentIds);
  if ('error' in withheld) {
    res.status(400).json({ error: withheld.error });
    return;
  }

  const release = await ResultRelease.create({
    schoolId,
    classId,
    term,
    releasedBy: req.auth!.userId,
    withheldStudentIds: withheld.ids,
  });

  const held = new Set(withheld.ids.map((id) => id.toString()));
  const students = await Student.find({ schoolId, classId, isActive: true });
  await notifyAvailable(
    schoolId,
    students.filter((s) => !held.has(s._id.toString())),
    klass.name,
    term
  );

  res.status(201).json(release);
});

// Change which pupils are held back on an already-released class + term.
// Parents of pupils who are no longer held back are told results are ready.
router.patch('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term, withheldStudentIds } = req.body ?? {};

  if (!classId || !term || withheldStudentIds === undefined) {
    res.status(400).json({ error: 'classId, term and withheldStudentIds are required' });
    return;
  }

  const release = await ResultRelease.findOne({ schoolId, classId, term });
  if (!release) {
    res.status(404).json({ error: 'Results for this class and term have not been released yet' });
    return;
  }

  const withheld = await parseWithheld(schoolId, classId, withheldStudentIds);
  if ('error' in withheld) {
    res.status(400).json({ error: withheld.error });
    return;
  }

  const before = new Set(release.withheldStudentIds.map((id) => id.toString()));
  const after = new Set(withheld.ids.map((id) => id.toString()));
  const nowReleased = [...before].filter((id) => !after.has(id));

  release.withheldStudentIds = withheld.ids;
  await release.save();

  if (nowReleased.length > 0) {
    const [klass, students] = await Promise.all([
      Class.findOne({ _id: classId, schoolId }).select('name'),
      Student.find({ schoolId, classId, _id: { $in: nowReleased }, isActive: true }),
    ]);
    await notifyAvailable(schoolId, students, klass?.name ?? 'your child’s class', term);
  }

  res.json(release);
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
