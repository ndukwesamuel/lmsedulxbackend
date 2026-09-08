import { Router } from 'express';
import { AttendanceLog } from '../models/AttendanceLog';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { toUTCMidnight } from '../utils/date';
import { notify } from '../services/notify';

const router = Router();

router.use(authenticate);

router.post('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, date, entries } = req.body ?? {};

  if (!classId || !date || !Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: 'classId, date, and a non-empty entries array are required' });
    return;
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }

  // Only the class's form teacher (or an admin) can mark attendance.
  // Subject teachers have no attendance permissions in MVP.
  if (req.auth!.role === 'teacher' && klass.formTeacherId.toString() !== req.auth!.userId) {
    res.status(403).json({ error: 'Only the class form teacher or an admin can mark attendance for this class' });
    return;
  }

  const day = toUTCMidnight(date);

  const results = await Promise.all(
    entries.map((entry: { studentId: string; present: boolean; comment?: string }) =>
      AttendanceLog.findOneAndUpdate(
        { schoolId, studentId: entry.studentId, classId, date: day },
        { $set: { present: entry.present, comment: entry.comment, markedBy: req.auth!.userId } },
        { new: true, upsert: true }
      )
    )
  );

  // Notify guardians of students marked absent today.
  const absentEntries = (entries as { studentId: string; present: boolean; comment?: string }[]).filter(
    (e) => !e.present
  );
  if (absentEntries.length > 0) {
    const absentStudents = await Student.find({
      schoolId,
      _id: { $in: absentEntries.map((e) => e.studentId) },
      guardianUserId: { $exists: true, $ne: null },
    });
    const commentByStudent = new Map(absentEntries.map((e) => [e.studentId, e.comment]));
    await Promise.all(
      absentStudents.map((s) => {
        const comment = commentByStudent.get(s._id.toString());
        const suffix = comment ? ` (${comment})` : '';
        return notify(
          schoolId,
          s.guardianUserId!,
          'attendance_absent',
          `${s.name} was marked absent on ${day.toDateString()}.${suffix}`
        );
      })
    );
  }

  res.status(200).json(results);
});

router.get('/', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId, studentId, date } = req.query;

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
    const logs = await AttendanceLog.find({ schoolId, studentId }).sort({ date: -1 });
    res.json(logs);
    return;
  }

  if (!classId) {
    res.status(400).json({ error: 'classId query param is required' });
    return;
  }

  if (req.auth!.role === 'teacher') {
    const klass = await Class.findOne({ _id: classId, schoolId });
    if (!klass || klass.formTeacherId.toString() !== req.auth!.userId) {
      res.status(403).json({ error: 'You may only view attendance for your own class(es)' });
      return;
    }
  }

  const filter: Record<string, unknown> = { schoolId, classId };
  if (date) {
    filter.date = toUTCMidnight(date as string);
  }

  const logs = await AttendanceLog.find(filter).sort({ date: -1 });
  res.json(logs);
});

// Per-student attendance rate for a class: (days present / total days marked) * 100.
router.get('/summary', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { classId } = req.query;

  if (!classId) {
    res.status(400).json({ error: 'classId query param is required' });
    return;
  }

  const klass = await Class.findOne({ _id: classId, schoolId });
  if (!klass) {
    res.status(404).json({ error: 'Class not found' });
    return;
  }
  if (req.auth!.role === 'teacher' && klass.formTeacherId.toString() !== req.auth!.userId) {
    res.status(403).json({ error: 'You may only view attendance for your own class(es)' });
    return;
  }

  const students = await Student.find({ schoolId, classId, isActive: true }).sort({ name: 1 });
  const logs = await AttendanceLog.find({ schoolId, classId });

  const byStudent = new Map<string, { present: number; total: number }>();
  for (const log of logs) {
    const key = log.studentId.toString();
    const row = byStudent.get(key) ?? { present: 0, total: 0 };
    row.total += 1;
    if (log.present) row.present += 1;
    byStudent.set(key, row);
  }

  const summary = students.map((s) => {
    const row = byStudent.get(s._id.toString()) ?? { present: 0, total: 0 };
    return {
      studentId: s._id,
      name: s.name,
      daysPresent: row.present,
      totalDays: row.total,
      attendanceRate: row.total > 0 ? (row.present / row.total) * 100 : null,
    };
  });

  res.json(summary);
});

export default router;
