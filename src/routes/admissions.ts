import { Router } from 'express';
import mongoose from 'mongoose';
import { Admission, ADMISSION_STATUSES, AdmissionStatus } from '../models/Admission';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { Fee } from '../models/Fee';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { isTransitionAllowed } from '../services/admissionTransitions';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const admissions = await Admission.find({ schoolId });
  res.json(admissions);
});

router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { applicantName } = req.body ?? {};

  if (!applicantName) {
    res.status(400).json({ error: 'applicantName is required' });
    return;
  }

  const admission = await Admission.create({
    schoolId,
    applicantName,
    status: 'Applied',
    statusHistory: [{ status: 'Applied', changedAt: new Date(), changedBy: req.auth!.userId }],
  });

  res.status(201).json(admission);
});

// Capture/update guardian contact details, independent of the status transition.
router.patch('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { guardianName, guardianPhone, guardianEmail } = req.body ?? {};

  const admission = await Admission.findOneAndUpdate(
    { _id: req.params.id, schoolId },
    { $set: { guardianName, guardianPhone, guardianEmail } },
    { new: true }
  );
  if (!admission) {
    res.status(404).json({ error: 'Admission not found' });
    return;
  }

  res.json(admission);
});

router.patch('/:id/status', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { newStatus, classId, dob, feeAmount } = req.body ?? {};

  if (!newStatus || !ADMISSION_STATUSES.includes(newStatus)) {
    res.status(400).json({ error: 'newStatus is required and must be a valid admission status' });
    return;
  }

  const admission = await Admission.findOne({ _id: req.params.id, schoolId });
  if (!admission) {
    res.status(404).json({ error: 'Admission not found' });
    return;
  }

  const from = admission.status;
  const to = newStatus as AdmissionStatus;

  if (!isTransitionAllowed(from, to)) {
    res.status(400).json({ error: `Transition from "${from}" to "${to}" is not allowed` });
    return;
  }

  // The Admission model (PRD section 5) has no dob field, but Student.dob is
  // required — so classId and dob must be supplied on the transition to Active.
  if (to === 'Active' && (!classId || !dob)) {
    res.status(400).json({ error: 'classId and dob are required when transitioning an admission to Active' });
    return;
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      admission.status = to;
      admission.statusHistory.push({ status: to, changedAt: new Date(), changedBy: req.auth!.userId as any });
      await admission.save({ session });

      if (to === 'Active') {
        const [student] = await Student.create(
          [
            {
              schoolId,
              name: admission.applicantName,
              dob,
              classId,
              admissionId: admission._id,
              isActive: true,
            },
          ],
          { session }
        );

        // Admission Fixes (feedback deck): registration should also capture
        // the assigned fee structure. feeAmount is optional — a school may
        // finalize fees separately — so only create a Fee record if given.
        if (feeAmount !== undefined) {
          const klass = await Class.findOne({ _id: classId, schoolId }).session(session);
          if (klass) {
            await Fee.create(
              [{ schoolId, studentId: student._id, term: klass.term, amountAssigned: feeAmount, amountPaid: 0 }],
              { session }
            );
          }
        }
      }
    });
  } finally {
    await session.endSession();
  }

  res.json(admission);
});

export default router;
