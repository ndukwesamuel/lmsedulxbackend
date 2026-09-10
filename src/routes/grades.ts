import { Router } from 'express';
import { Grade } from '../models/Grade';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { isAuthorizedToGrade, letterGrade } from '../services/grading';
import { notify } from '../services/notify';
import { isResultReleased } from '../services/resultRelease';

const router = Router();

router.use(authenticate);

function withDerived(grade: { toObject: () => any }) {
  const g = grade.toObject();
  const total = g.caScore + g.examScore;
  return { ...g, total, letterGrade: letterGrade(total) };
}

router.post('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, classId, subject, term, caScore, examScore } = req.body ?? {};

  if (!studentId || !classId || !subject || !term || caScore === undefined || examScore === undefined) {
    res.status(400).json({ error: 'studentId, classId, subject, term, caScore, and examScore are required' });
    return;
  }
  if (typeof caScore !== 'number' || caScore < 0 || caScore > 40) {
    res.status(400).json({ error: 'caScore must be a number between 0 and 40' });
    return;
  }
  if (typeof examScore !== 'number' || examScore < 0 || examScore > 60) {
    res.status(400).json({ error: 'examScore must be a number between 0 and 60' });
    return;
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }

  if (req.auth!.role === 'teacher' && !isAuthorizedToGrade(klass, req.auth!.userId, subject)) {
    res.status(403).json({ error: 'You may only enter grades for a subject you teach on this class' });
    return;
  }

  const student = await Student.findOne({ _id: studentId, schoolId, classId });
  if (!student) {
    res.status(404).json({ error: 'Student not found in this class' });
    return;
  }

  const grade = await Grade.findOneAndUpdate(
    { schoolId, studentId, classId, subject, term },
    { $set: { caScore, examScore, enteredBy: req.auth!.userId } },
    { new: true, upsert: true }
  );

  // Only notify the parent with the score itself once the school has
  // released this class + term. Until then the release endpoint is what
  // tells parents results are available.
  const total = caScore + examScore;
  if (student.guardianUserId && (await isResultReleased(schoolId, classId, term))) {
    await notify(
      schoolId,
      student.guardianUserId,
      'grade_posted',
      `${student.name} received ${total} (${letterGrade(total)}) in ${subject} for ${term}.`
    );
  }

  res.status(200).json(withDerived(grade));
});

router.get('/', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, classId, term } = req.query;

  const filter: Record<string, unknown> = { schoolId };
  if (classId) filter.classId = classId;
  if (term) filter.term = term;

  if (req.auth!.role === 'parent') {
    if (!studentId) {
      res.status(400).json({ error: 'studentId query param is required' });
      return;
    }
    const student = await Student.findOne({ _id: studentId, schoolId, guardianUserId: req.auth!.userId });
    if (!student) {
      res.status(404).json({ error: 'Student not found' });
      return;
    }
    filter.studentId = studentId;
  } else if (studentId) {
    filter.studentId = studentId;
  }

  const grades = await Grade.find(filter).sort({ term: 1, subject: 1 });

  // Parents only see grades for a class + term the school has released.
  if (req.auth!.role === 'parent') {
    const releaseChecks = new Map<string, Promise<boolean>>();
    const released = await Promise.all(
      grades.map((g) => {
        const key = `${g.classId}:${g.term}`;
        if (!releaseChecks.has(key)) {
          releaseChecks.set(key, isResultReleased(schoolId, g.classId, g.term));
        }
        return releaseChecks.get(key)!;
      })
    );
    res.json(grades.filter((_, i) => released[i]).map(withDerived));
    return;
  }

  res.json(grades.map(withDerived));
});

export default router;
