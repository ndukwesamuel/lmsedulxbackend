import { Router } from 'express';
import { ReportCard, CONDUCT_RATINGS } from '../models/ReportCard';
import { Grade } from '../models/Grade';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { AttendanceLog } from '../models/AttendanceLog';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { gradeBandFor, getGradingScale, teachesOnClass } from '../services/grading';
import { isResultReleased } from '../services/resultRelease';
import { isSchoolTerm } from '../services/terms';

const router = Router();

router.use(authenticate);

// Form teacher (or admin) sets the conduct rating + comment for a student's term.
router.patch('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, classId, term, conductRating, teacherComment } = req.body ?? {};

  if (!studentId || !classId || !term) {
    res.status(400).json({ error: 'studentId, classId, and term are required' });
    return;
  }
  if (conductRating && !CONDUCT_RATINGS.includes(conductRating)) {
    res.status(400).json({ error: `conductRating must be one of: ${CONDUCT_RATINGS.join(', ')}` });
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
  if (req.auth!.role === 'teacher' && klass.formTeacherId.toString() !== req.auth!.userId) {
    res.status(403).json({ error: 'Only the class form teacher or an admin can set conduct and comments' });
    return;
  }

  const update: Record<string, unknown> = {};
  if (conductRating !== undefined) update.conductRating = conductRating;
  if (teacherComment !== undefined) {
    update.teacherComment = teacherComment;
    update.teacherCommentBy = req.auth!.userId;
  }

  const reportCard = await ReportCard.findOneAndUpdate(
    { schoolId, studentId, term },
    { $set: { classId, ...update } },
    { new: true, upsert: true }
  );

  res.status(200).json(reportCard);
});

// Admin-only remark, kept separate from the teacher's comment.
router.patch('/:studentId/admin-remark', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { term, adminRemark } = req.body ?? {};

  if (!term || adminRemark === undefined) {
    res.status(400).json({ error: 'term and adminRemark are required' });
    return;
  }

  const student = await Student.findOne({ _id: req.params.studentId, schoolId });
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const reportCard = await ReportCard.findOneAndUpdate(
    { schoolId, studentId: req.params.studentId, term },
    { $set: { classId: student.classId, adminRemark, adminRemarkBy: req.auth!.userId } },
    { new: true, upsert: true }
  );

  res.json(reportCard);
});

// Full result card: grades across every subject, conduct/comments, and attendance.
router.get('/:studentId', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { term } = req.query;

  if (!term) {
    res.status(400).json({ error: 'term query param is required' });
    return;
  }

  const student = await Student.findOne({ _id: req.params.studentId, schoolId });
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  if (req.auth!.role === 'parent' && student.guardianUserId?.toString() !== req.auth!.userId) {
    res.status(403).json({ error: 'You may only view your own child’s result card' });
    return;
  }
  if (req.auth!.role === 'teacher') {
    const klass = await Class.findOne({ _id: student.classId, schoolId });
    if (!klass || !teachesOnClass(klass, req.auth!.userId)) {
      res.status(403).json({ error: 'You may only view result cards for students in your class(es)' });
      return;
    }
  }

  const [grades, reportCard, attendanceLogs, released, scale] = await Promise.all([
    Grade.find({ schoolId, studentId: student._id, term }).sort({ subject: 1 }),
    ReportCard.findOne({ schoolId, studentId: student._id, term }),
    // Note: AttendanceLog has no `term` field (PRD's schema tracks date only),
    // so this is the student's all-time attendance for their current class,
    // not scoped to this specific term.
    AttendanceLog.find({ schoolId, studentId: student._id, classId: student.classId }),
    isResultReleased(schoolId, student.classId, term as string),
    getGradingScale(schoolId),
  ]);

  const present = attendanceLogs.filter((l) => l.present).length;
  const totalDays = attendanceLogs.length;
  const attendance = {
    daysPresent: present,
    totalDays,
    attendanceRate: totalDays > 0 ? (present / totalDays) * 100 : null,
  };

  // Parents only see academic results once the school has released this
  // class + term. Attendance is not gated. Staff always see everything.
  if (req.auth!.role === 'parent' && !released) {
    res.json({
      student: { id: student._id, name: student.name, classId: student.classId },
      term,
      released: false,
      subjects: [],
      conductRating: null,
      teacherComment: null,
      adminRemark: null,
      attendance,
    });
    return;
  }

  res.json({
    student: { id: student._id, name: student.name, classId: student.classId },
    term,
    released,
    subjects: grades.map((g) => {
      const total = g.caScore + g.examScore;
      const band = gradeBandFor(total, scale);
      return {
        subject: g.subject,
        caScore: g.caScore,
        examScore: g.examScore,
        total,
        letterGrade: band.grade,
        remark: band.remark,
      };
    }),
    conductRating: reportCard?.conductRating ?? null,
    teacherComment: reportCard?.teacherComment ?? null,
    adminRemark: reportCard?.adminRemark ?? null,
    attendance,
  });
});

export default router;
