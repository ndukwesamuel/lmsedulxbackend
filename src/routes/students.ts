import { Router } from 'express';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { User } from '../models/User';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);

// A parent only ever sees their own linked children; a teacher only sees
// students in classes they teach (as form or subject teacher).
async function restrictToOwnStudents(req: AuthedRequest, filter: Record<string, unknown>) {
  const { schoolId, userId, role } = req.auth!;
  if (role === 'parent') filter.guardianUserId = userId;
  if (role === 'teacher') {
    const classIds = await Class.find({
      schoolId,
      $or: [{ formTeacherId: userId }, { 'subjects.teacherId': userId }],
    }).distinct('_id');
    filter.classId = { $in: classIds };
  }
}

router.get('/', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const filter: Record<string, unknown> = { schoolId, isActive: true };
  await restrictToOwnStudents(req, filter);
  const students = await Student.find(filter);
  res.json(students);
});

router.get('/:id', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const filter: Record<string, unknown> = { _id: req.params.id, schoolId };
  await restrictToOwnStudents(req, filter);
  const student = await Student.findOne(filter);
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  res.json(student);
});

router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { name, dob, classId, guardianUserId, admissionId } = req.body ?? {};

  if (!name || !dob || !classId) {
    res.status(400).json({ error: 'name, dob, and classId are required' });
    return;
  }

  const student = await Student.create({
    schoolId,
    name,
    dob,
    classId,
    guardianUserId,
    admissionId,
    isActive: true,
  });

  res.status(201).json(student);
});

router.patch('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { name, dob, classId, guardianUserId, isActive } = req.body ?? {};

  // The class and parent must belong to this school. guardianUserId of null
  // or '' unlinks the parent.
  if (classId !== undefined && !(await Class.findOne({ _id: classId, schoolId }))) {
    res.status(400).json({ error: 'Class not found in this school' });
    return;
  }
  const unlinkGuardian = guardianUserId === null || guardianUserId === '';
  if (guardianUserId && !(await User.findOne({ _id: guardianUserId, schoolId, role: 'parent', isActive: { $ne: false } }))) {
    res.status(400).json({ error: 'guardianUserId must be an active parent account in this school' });
    return;
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    res.status(400).json({ error: 'name cannot be empty' });
    return;
  }

  const set: Record<string, unknown> = {};
  if (name !== undefined) set.name = name.trim();
  if (dob !== undefined) set.dob = dob;
  if (classId !== undefined) set.classId = classId;
  if (guardianUserId) set.guardianUserId = guardianUserId;
  if (isActive !== undefined) set.isActive = isActive;

  const student = await Student.findOneAndUpdate(
    { _id: req.params.id, schoolId },
    { $set: set, ...(unlinkGuardian ? { $unset: { guardianUserId: 1 } } : {}) },
    { new: true }
  );

  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  res.json(student);
});

router.delete('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;

  // Soft delete only — never hard-delete a student record.
  const student = await Student.findOneAndUpdate(
    { _id: req.params.id, schoolId },
    { $set: { isActive: false } },
    { new: true }
  );

  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  res.json(student);
});

export default router;
