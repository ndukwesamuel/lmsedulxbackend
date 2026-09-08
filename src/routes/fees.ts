import { Router } from 'express';
import { Fee } from '../models/Fee';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);

function withStatus(fee: { toObject: () => any }) {
  const f = fee.toObject();
  const status = f.amountPaid >= f.amountAssigned ? 'paid' : f.amountPaid > 0 ? 'partial' : 'unpaid';
  return { ...f, status };
}

// Assign (or re-assign) a student's fee structure for a term. Admin only.
router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, term, amountAssigned } = req.body ?? {};

  if (!studentId || !term || amountAssigned === undefined) {
    res.status(400).json({ error: 'studentId, term, and amountAssigned are required' });
    return;
  }
  if (typeof amountAssigned !== 'number' || amountAssigned < 0) {
    res.status(400).json({ error: 'amountAssigned must be a non-negative number' });
    return;
  }

  const student = await Student.findOne({ _id: studentId, schoolId });
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const fee = await Fee.findOneAndUpdate(
    { schoolId, studentId, term },
    { $set: { amountAssigned }, $setOnInsert: { amountPaid: 0 } },
    { new: true, upsert: true }
  );

  res.status(200).json(withStatus(fee));
});

// Record a payment (sets the cumulative amount paid). Admin only.
router.patch('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { amountPaid } = req.body ?? {};

  if (typeof amountPaid !== 'number' || amountPaid < 0) {
    res.status(400).json({ error: 'amountPaid must be a non-negative number' });
    return;
  }

  const fee = await Fee.findOneAndUpdate({ _id: req.params.id, schoolId }, { $set: { amountPaid } }, { new: true });
  if (!fee) {
    res.status(404).json({ error: 'Fee record not found' });
    return;
  }

  res.json(withStatus(fee));
});

router.get('/', requireRole('admin', 'parent'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { studentId, term } = req.query;

  const filter: Record<string, unknown> = { schoolId };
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

  const fees = await Fee.find(filter).sort({ term: 1 });
  res.json(fees.map(withStatus));
});

export default router;
