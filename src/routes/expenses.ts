import { Router } from 'express';
import { Expense } from '../models/Expense';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);
router.use(requireRole('admin'));

router.post('/', async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { category, description, amount, date } = req.body ?? {};

  if (!category || !description || amount === undefined) {
    res.status(400).json({ error: 'category, description, and amount are required' });
    return;
  }
  if (typeof amount !== 'number' || amount < 0) {
    res.status(400).json({ error: 'amount must be a non-negative number' });
    return;
  }

  const expense = await Expense.create({
    schoolId,
    category,
    description,
    amount,
    date: date ? new Date(date) : new Date(),
    createdBy: req.auth!.userId,
  });

  res.status(201).json(expense);
});

router.get('/', async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const expenses = await Expense.find({ schoolId }).sort({ date: -1 });
  res.json(expenses);
});

export default router;
