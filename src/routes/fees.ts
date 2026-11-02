import { Router } from 'express';
import { Fee } from '../models/Fee';
import { Student } from '../models/Student';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { isSchoolTerm } from '../services/terms';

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

// Save a class's fee sheet: { term, entries: [{ studentId, amountAssigned, amountPaid }] }.
// amountPaid is the total paid so far. Everything is checked before anything
// is saved. Admin only.
router.post('/bulk', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { term, entries } = req.body ?? {};

  if (!term || !Array.isArray(entries) || entries.length === 0 || entries.length > 500) {
    res.status(400).json({ error: 'term and a list of up to 500 entries are required' });
    return;
  }
  if (!(await isSchoolTerm(schoolId, term))) {
    res.status(400).json({ error: `${term} is not one of the school’s terms` });
    return;
  }
  const ids = new Set<string>();
  for (const e of entries) {
    if (typeof e?.studentId !== 'string' || ids.has(e.studentId)) {
      res.status(400).json({ error: 'Every entry needs a studentId, once' });
      return;
    }
    ids.add(e.studentId);
    if (typeof e.amountAssigned !== 'number' || e.amountAssigned < 0) {
      res.status(400).json({ error: 'amountAssigned must be a non-negative number' });
      return;
    }
    if (typeof e.amountPaid !== 'number' || e.amountPaid < 0) {
      res.status(400).json({ error: 'amountPaid must be a non-negative number' });
      return;
    }
  }

  const count = await Student.countDocuments({ schoolId, _id: { $in: [...ids] } });
  if (count !== ids.size) {
    res.status(404).json({ error: 'Every student must be in this school' });
    return;
  }

  const fees = await Promise.all(
    entries.map((e: { studentId: string; amountAssigned: number; amountPaid: number }) =>
      Fee.findOneAndUpdate(
        { schoolId, studentId: e.studentId, term },
        { $set: { amountAssigned: e.amountAssigned, amountPaid: e.amountPaid } },
        { new: true, upsert: true }
      )
    )
  );

  res.json(fees.map((f) => withStatus(f!)));
});

// Remove a fee record (e.g. assigned to the wrong student). Admin only.
router.delete('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const fee = await Fee.findOneAndDelete({ _id: req.params.id, schoolId });
  if (!fee) {
    res.status(404).json({ error: 'Fee record not found' });
    return;
  }
  res.status(204).end();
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
