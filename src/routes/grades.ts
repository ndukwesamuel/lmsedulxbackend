import { Router } from 'express';
import { Grade } from '../models/Grade';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { isAuthorizedToGrade, letterGrade } from '../services/grading';
import { notify } from '../services/notify';

const router = Router();

router.use(authenticate);

router.post('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, classId, subject, term, score } = req.body ?? {};

  if (!studentId || !classId || !subject || !term || score === undefined) {
    res.status(400).json({ error: 'studentId, classId, subject, term, and score are required' });
    return;
  }
  if (typeof score !== 'number' || score < 0 || score > 100) {
    res.status(400).json({ error: 'score must be a number between 0 and 100' });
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
    { $set: { score, enteredBy: req.auth!.userId } },
    { new: true, upsert: true }
  );

  if (student.guardianUserId) {
    await notify(
      schoolId,
      student.guardianUserId,
      'grade_posted',
      `${student.name} received ${score} (${letterGrade(score)}) in ${subject} for ${term}.`
    );
  }

  res.status(200).json({ ...grade.toObject(), letterGrade: letterGrade(grade.score) });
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
  res.json(grades.map((g) => ({ ...g.toObject(), letterGrade: letterGrade(g.score) })));
});

export default router;
