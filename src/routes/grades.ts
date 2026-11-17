import { Router } from 'express';
import { Types } from 'mongoose';
import { Grade } from '../models/Grade';
import { Class, IClass } from '../models/Class';
import { Student } from '../models/Student';
import { Subject, ISubject } from '../models/Subject';
import { IGradeBand } from '../models/School';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { findClassSubject, getGradingScale, isAuthorizedToGrade, letterGrade } from '../services/grading';
import { notify } from '../services/notify';
import { resultStatusFor } from '../services/resultRelease';
import { isSchoolTerm } from '../services/terms';

const router = Router();

router.use(authenticate);

const MAX_BULK = 200;

function withDerived(grade: { toObject: () => any }, scale: IGradeBand[]) {
  const g = grade.toObject();
  const total = g.caScore + g.examScore;
  return { ...g, total, letterGrade: letterGrade(total, scale) };
}

function scoreError(caScore: unknown, examScore: unknown): string | null {
  if (typeof caScore !== 'number' || caScore < 0 || caScore > 40) return 'caScore must be a number between 0 and 40';
  if (typeof examScore !== 'number' || examScore < 0 || examScore > 60) return 'examScore must be a number between 0 and 60';
  return null;
}

type GradingContext = { klass: IClass; subject: ISubject } | { status: number; error: string };

// Shared checks for entering grades: the term is one of the school's, the
// subject is taken by the class, and a teacher may grade it.
async function loadGradingContext(req: AuthedRequest, classId: unknown, subjectId: unknown, term: unknown): Promise<GradingContext> {
  const schoolId = req.auth!.schoolId;
  if (typeof subjectId !== 'string' || !Types.ObjectId.isValid(subjectId)) return { status: 400, error: 'Invalid subjectId' };
  if (typeof term !== 'string' || !(await isSchoolTerm(schoolId, term))) {
    return { status: 400, error: `${term} is not one of the school’s terms` };
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) return { status: 404, error: 'Class not found' };

  const subject = await Subject.findOne({ _id: subjectId, schoolId, isActive: true });
  if (!subject || !findClassSubject(klass, subjectId)) return { status: 400, error: 'This subject is not taken by this class' };

  if (req.auth!.role === 'teacher' && !isAuthorizedToGrade(klass, req.auth!.userId, subjectId)) {
    return { status: 403, error: 'You may only enter grades for a subject you teach on this class' };
  }
  return { klass, subject };
}

router.post('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, classId, subjectId, term, caScore, examScore } = req.body ?? {};

  if (!studentId || !classId || !subjectId || !term || caScore === undefined || examScore === undefined) {
    res.status(400).json({ error: 'studentId, classId, subjectId, term, caScore, and examScore are required' });
    return;
  }
  const invalid = scoreError(caScore, examScore);
  if (invalid) {
    res.status(400).json({ error: invalid });
    return;
  }

  const ctx = await loadGradingContext(req, classId, subjectId, term);
  if ('error' in ctx) {
    res.status(ctx.status).json({ error: ctx.error });
    return;
  }
  const { subject } = ctx;

  const student = await Student.findOne({ _id: studentId, schoolId, classId });
  if (!student) {
    res.status(404).json({ error: 'Student not found in this class' });
    return;
  }

  const grade = await Grade.findOneAndUpdate(
    { schoolId, studentId, classId, subjectId: subject._id, term },
    { $set: { subject: subject.name, caScore, examScore, enteredBy: req.auth!.userId } },
    { new: true, upsert: true }
  );

  // Only notify the parent with the score itself once the school has
  // released this class + term. Until then the release endpoint is what
  // tells parents results are available.
  const scale = await getGradingScale(schoolId);
  const total = caScore + examScore;
  if (student.guardianUserId && (await resultStatusFor(schoolId, classId, term, student._id)) === 'released') {
    await notify(
      schoolId,
      student.guardianUserId,
      'grade_posted',
      `${student.name} received ${total} (${letterGrade(total, scale)}) in ${subject.name} for ${term}.`
    );
  }

  res.status(200).json(withDerived(grade, scale));
});

// Save a whole subject's score sheet at once:
// { classId, subjectId, term, entries: [{ studentId, caScore, examScore }] }.
// Everything is checked before anything is saved, so a bad row saves nothing.
router.post('/bulk', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, subjectId, term, entries } = req.body ?? {};

  if (!classId || !subjectId || !term || !Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: 'classId, subjectId, term and a non-empty entries list are required' });
    return;
  }
  if (entries.length > MAX_BULK) {
    res.status(400).json({ error: `At most ${MAX_BULK} scores can be saved at once` });
    return;
  }

  const ids = new Set<string>();
  for (const e of entries) {
    if (typeof e?.studentId !== 'string' || !Types.ObjectId.isValid(e.studentId)) {
      res.status(400).json({ error: 'Every entry needs a valid studentId' });
      return;
    }
    if (ids.has(e.studentId)) {
      res.status(400).json({ error: 'A student appears twice in the score sheet' });
      return;
    }
    ids.add(e.studentId);
    const invalid = scoreError(e.caScore, e.examScore);
    if (invalid) {
      res.status(400).json({ error: invalid });
      return;
    }
  }

  const ctx = await loadGradingContext(req, classId, subjectId, term);
  if ('error' in ctx) {
    res.status(ctx.status).json({ error: ctx.error });
    return;
  }
  const { subject } = ctx;

  const students = await Student.find({ schoolId, classId, _id: { $in: [...ids] } });
  if (students.length !== ids.size) {
    res.status(404).json({ error: 'Every student must be in this class' });
    return;
  }

  const grades = await Promise.all(
    entries.map((e: { studentId: string; caScore: number; examScore: number }) =>
      Grade.findOneAndUpdate(
        { schoolId, studentId: e.studentId, classId, subjectId: subject._id, term },
        { $set: { subject: subject.name, caScore: e.caScore, examScore: e.examScore, enteredBy: req.auth!.userId } },
        { new: true, upsert: true }
      )
    )
  );

  const scale = await getGradingScale(schoolId);
  {
    const byId = new Map(students.map((s) => [s._id.toString(), s]));
    await Promise.all(
      entries.map(async (e: { studentId: string; caScore: number; examScore: number }) => {
        const student = byId.get(e.studentId)!;
        if (!student.guardianUserId) return null;
        if ((await resultStatusFor(schoolId, classId, term, student._id)) !== 'released') return null;
        const total = e.caScore + e.examScore;
        return notify(
          schoolId,
          student.guardianUserId,
          'grade_posted',
          `${student.name} received ${total} (${letterGrade(total, scale)}) in ${subject.name} for ${term}.`
        );
      })
    );
  }

  res.json(grades.map((g) => withDerived(g!, scale)));
});

// Delete one score. Same permission as entering it: the class's form
// teacher, the subject's teacher, or an admin.
router.delete('/:id', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  if (!Types.ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: 'Grade not found' });
    return;
  }

  const grade = await Grade.findOne({ _id: req.params.id, schoolId });
  if (!grade) {
    res.status(404).json({ error: 'Grade not found' });
    return;
  }

  if (req.auth!.role === 'teacher') {
    const klass = await Class.findOne({ _id: grade.classId, schoolId });
    if (!klass || !isAuthorizedToGrade(klass, req.auth!.userId, grade.subjectId.toString())) {
      res.status(403).json({ error: 'You may only delete grades for a subject you teach on this class' });
      return;
    }
  }

  await Grade.deleteOne({ _id: grade._id, schoolId });
  res.status(204).end();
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

  const [grades, scale] = await Promise.all([Grade.find(filter).sort({ term: 1, subject: 1 }), getGradingScale(schoolId)]);

  // Parents only see grades for a class + term the school has released, and
  // not while their child's result is withheld.
  if (req.auth!.role === 'parent') {
    const releaseChecks = new Map<string, Promise<boolean>>();
    const released = await Promise.all(
      grades.map((g) => {
        const key = `${g.classId}:${g.term}`;
        if (!releaseChecks.has(key)) {
          releaseChecks.set(
            key,
            resultStatusFor(schoolId, g.classId, g.term, g.studentId).then((status) => status === 'released')
          );
        }
        return releaseChecks.get(key)!;
      })
    );
    res.json(grades.filter((_, i) => released[i]).map((g) => withDerived(g, scale)));
    return;
  }

  res.json(grades.map((g) => withDerived(g, scale)));
});

export default router;
