import { Router } from 'express';
import { ReportCard, CONDUCT_RATINGS } from '../models/ReportCard';
import { Grade } from '../models/Grade';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { AttendanceLog } from '../models/AttendanceLog';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { gradeBandFor, getGradingScale, teachesOnClass } from '../services/grading';
import { resultStatusFor } from '../services/resultRelease';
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

// Conduct + comment for a whole class and term, for the form teacher's sheet.
router.get('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term } = req.query;
  if (!classId || !term) {
    res.status(400).json({ error: 'classId and term query params are required' });
    return;
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }
  if (req.auth!.role === 'teacher' && klass.formTeacherId.toString() !== req.auth!.userId) {
    res.status(403).json({ error: 'Only the class form teacher or an admin can see conduct and comments' });
    return;
  }

  const students = await Student.find({ schoolId, classId }).select('_id');
  const cards = await ReportCard.find({ schoolId, term, studentId: { $in: students.map((s) => s._id) } });
  res.json(cards);
});

// Save conduct + comment for several students at once:
// { classId, term, entries: [{ studentId, conductRating?, teacherComment? }] }.
router.post('/bulk', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, term, entries } = req.body ?? {};

  if (!classId || !term || !Array.isArray(entries) || entries.length === 0 || entries.length > 200) {
    res.status(400).json({ error: 'classId, term and a list of up to 200 entries are required' });
    return;
  }
  for (const e of entries) {
    if (typeof e?.studentId !== 'string') {
      res.status(400).json({ error: 'Every entry needs a studentId' });
      return;
    }
    if (e.conductRating && !CONDUCT_RATINGS.includes(e.conductRating)) {
      res.status(400).json({ error: `conductRating must be one of: ${CONDUCT_RATINGS.join(', ')}` });
      return;
    }
    if (e.teacherComment !== undefined && (typeof e.teacherComment !== 'string' || e.teacherComment.length > 500)) {
      res.status(400).json({ error: 'teacherComment must be text of up to 500 characters' });
      return;
    }
    if (e.adminRemark !== undefined) {
      if (req.auth!.role !== 'admin') {
        res.status(403).json({ error: 'Only an admin can set the admin remark' });
        return;
      }
      if (typeof e.adminRemark !== 'string' || e.adminRemark.length > 500) {
        res.status(400).json({ error: 'adminRemark must be text of up to 500 characters' });
        return;
      }
    }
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

  const studentIds = [...new Set(entries.map((e: { studentId: string }) => e.studentId))];
  const count = await Student.countDocuments({ schoolId, classId, _id: { $in: studentIds } });
  if (count !== studentIds.length || studentIds.length !== entries.length) {
    res.status(400).json({ error: 'Every student must be in this class, once' });
    return;
  }

  const cards = await Promise.all(
    entries.map((e: { studentId: string; conductRating?: string; teacherComment?: string; adminRemark?: string }) => {
      const set: Record<string, unknown> = { classId };
      const unset: Record<string, 1> = {};
      if (e.conductRating) set.conductRating = e.conductRating;
      else if (e.conductRating === '' || e.conductRating === null) unset.conductRating = 1;
      if (e.teacherComment !== undefined) {
        set.teacherComment = e.teacherComment.trim();
        set.teacherCommentBy = req.auth!.userId;
      }
      if (e.adminRemark !== undefined) {
        set.adminRemark = e.adminRemark.trim();
        set.adminRemarkBy = req.auth!.userId;
      }
      return ReportCard.findOneAndUpdate(
        { schoolId, studentId: e.studentId, term },
        { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        { new: true, upsert: true }
      );
    })
  );

  res.json(cards);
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

  const [grades, reportCard, attendanceLogs, status, scale, klass] = await Promise.all([
    Grade.find({ schoolId, studentId: student._id, term }).sort({ subject: 1 }),
    ReportCard.findOne({ schoolId, studentId: student._id, term }),
    // Note: AttendanceLog has no `term` field (PRD's schema tracks date only),
    // so this is the student's all-time attendance for their current class,
    // not scoped to this specific term.
    AttendanceLog.find({ schoolId, studentId: student._id, classId: student.classId }),
    resultStatusFor(schoolId, student.classId, term as string, student._id),
    getGradingScale(schoolId),
    Class.findOne({ _id: student.classId, schoolId }).select('name'),
  ]);
  const released = status === 'released';
  const withheld = status === 'withheld';
  const studentInfo = { id: student._id, name: student.name, classId: student.classId, className: klass?.name ?? null };

  const present = attendanceLogs.filter((l) => l.present).length;
  const totalDays = attendanceLogs.length;
  const attendance = {
    daysPresent: present,
    totalDays,
    attendanceRate: totalDays > 0 ? (present / totalDays) * 100 : null,
  };

  // Parents only see academic results once the school has released this
  // class + term and hasn't withheld this child's result (e.g. for unpaid
  // fees). Attendance is not gated. Staff always see everything.
  if (req.auth!.role === 'parent' && !released) {
    res.json({
      student: studentInfo,
      term,
      released: false,
      withheld,
      subjects: [],
      conductRating: null,
      teacherComment: null,
      adminRemark: null,
      attendance,
    });
    return;
  }

  const totalScore = grades.reduce((sum, g) => sum + g.caScore + g.examScore, 0);
  res.json({
    student: studentInfo,
    term,
    released,
    withheld,
    totalScore,
    average: grades.length > 0 ? Math.round((totalScore / grades.length) * 10) / 10 : null,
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
