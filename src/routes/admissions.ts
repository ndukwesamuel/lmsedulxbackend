import { Router } from 'express';
import mongoose from 'mongoose';
import { Admission, ADMISSION_STATUSES, AdmissionStatus } from '../models/Admission';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { Fee } from '../models/Fee';
import { School } from '../models/School';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { isTransitionAllowed } from '../services/admissionTransitions';
import {
  validateDocument,
  missingRegistrationFields,
  generateRegistrationNumber,
} from '../services/registration';

const router = Router();

router.use(authenticate);

// Heavy base64 document blobs are excluded from the list; fetch a single
// admission to get the full registration form including images.
const LIST_PROJECTION = '-registration.passportPhoto -registration.birthCertificate';

router.get('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const admissions = await Admission.find({ schoolId }).select(LIST_PROJECTION);
  res.json(admissions);
});

router.get('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const admission = await Admission.findOne({ _id: req.params.id, schoolId });
  if (!admission) {
    res.status(404).json({ error: 'Admission not found' });
    return;
  }
  res.json(admission);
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
  ).select(LIST_PROJECTION);
  if (!admission) {
    res.status(404).json({ error: 'Admission not found' });
    return;
  }

  res.json(admission);
});

// Full registration form (child bio, parents/guardian, passport photo, birth
// certificate). Can be submitted/updated any time before Registered.
router.patch('/:id/registration', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const body = req.body ?? {};

  const admission = await Admission.findOne({ _id: req.params.id, schoolId });
  if (!admission) {
    res.status(404).json({ error: 'Admission not found' });
    return;
  }

  if (body.passportPhoto !== undefined && body.passportPhoto !== null) {
    const err = validateDocument(body.passportPhoto, 'Passport photograph', ['data:image/']);
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
  }
  if (body.birthCertificate !== undefined && body.birthCertificate !== null) {
    const err = validateDocument(body.birthCertificate, 'Birth certificate', [
      'data:image/',
      'data:application/pdf',
    ]);
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
  }

  const fields = [
    'dob',
    'gender',
    'placeOfBirth',
    'nationality',
    'healthIssues',
    'residentialAddress',
    'father',
    'mother',
    'guardian',
    'passportPhoto',
    'birthCertificate',
  ] as const;

  const current =
    admission.registration && typeof (admission.registration as any).toObject === 'function'
      ? (admission.registration as any).toObject()
      : { ...(admission.registration ?? {}) };
  const next: Record<string, unknown> = { ...current };
  for (const f of fields) {
    if (body[f] !== undefined) next[f] = body[f];
  }
  next.submittedAt = new Date();
  // The registration number is only ever assigned by the Registered transition.
  next.registrationNumber = current.registrationNumber;

  admission.set('registration', next);
  await admission.save();

  res.json(admission);
});

router.patch('/:id/status', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { newStatus, classId, dob: dobFromBody, feeAmount } = req.body ?? {};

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

  // Registration gate: the full form + documents must be on file before an
  // applicant can be registered, and this is where the reg number is minted.
  if (to === 'Registered') {
    const missing = missingRegistrationFields(admission.registration);
    if (missing.length > 0) {
      res.status(400).json({ error: `Registration form incomplete — missing: ${missing.join(', ')}` });
      return;
    }
  }

  // dob for the Student record comes from the registration form, or an
  // explicit dob on the request as a fallback.
  const resolvedDob = admission.registration?.dob ?? dobFromBody;
  if (to === 'Active' && (!classId || !resolvedDob)) {
    res.status(400).json({ error: 'classId is required (and a date of birth from the registration form or request) to make an admission Active' });
    return;
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (to === 'Registered' && !admission.registration?.registrationNumber) {
        const school = await School.findById(schoolId).session(session);
        const regNo = await generateRegistrationNumber(school?.code ?? 'SCH', schoolId);
        admission.set('registration.registrationNumber', regNo);
      }

      admission.status = to;
      admission.statusHistory.push({ status: to, changedAt: new Date(), changedBy: req.auth!.userId as any });
      await admission.save({ session });

      if (to === 'Active') {
        const [student] = await Student.create(
          [
            {
              schoolId,
              name: admission.applicantName,
              dob: resolvedDob,
              classId,
              admissionId: admission._id,
              isActive: true,
            },
          ],
          { session }
        );

        if (feeAmount !== undefined) {
          const klass = await Class.findOne({ _id: classId, schoolId }).session(session);
          const school = await School.findById(schoolId).select('currentTerm').session(session);
          if (klass) {
            await Fee.create(
              [{ schoolId, studentId: student._id, term: school?.currentTerm ?? klass.term, amountAssigned: feeAmount, amountPaid: 0 }],
              { session }
            );
          }
        }
      }
    });
  } finally {
    await session.endSession();
  }

  const fresh = await Admission.findOne({ _id: admission._id, schoolId }).select(LIST_PROJECTION);
  res.json(fresh);
});

export default router;
