import { Router } from 'express';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const filter: Record<string, unknown> = { schoolId, isActive: true };
  // A parent only ever sees their own linked children.
  if (req.auth!.role === 'parent') filter.guardianUserId = req.auth!.userId;
  const students = await Student.find(filter);
  res.json(students);
});

router.get('/:id', requireRole('admin', 'teacher', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const filter: Record<string, unknown> = { _id: req.params.id, schoolId };
  if (req.auth!.role === 'parent') filter.guardianUserId = req.auth!.userId;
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

  const student = await Student.findOneAndUpdate(
    { _id: req.params.id, schoolId },
    { $set: { name, dob, classId, guardianUserId, isActive } },
    { new: true, omitUndefined: true }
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
