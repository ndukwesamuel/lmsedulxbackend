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
    entries.map((entry: { studentId: string; present: boolean }) =>
      AttendanceLog.findOneAndUpdate(
        { schoolId, studentId: entry.studentId, classId, date: day },
        { $set: { present: entry.present, markedBy: req.auth!.userId } },
        { new: true, upsert: true }
      )
    )
  );

  // Notify guardians of students marked absent today.
  const absentEntries = (entries as { studentId: string; present: boolean }[]).filter((e) => !e.present);
  if (absentEntries.length > 0) {
    const absentStudents = await Student.find({
      schoolId,
      _id: { $in: absentEntries.map((e) => e.studentId) },
      guardianUserId: { $exists: true, $ne: null },
    });
    await Promise.all(
      absentStudents.map((s) =>
        notify(schoolId, s.guardianUserId!, 'attendance_absent', `${s.name} was marked absent on ${day.toDateString()}.`)
      )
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

export default router;
