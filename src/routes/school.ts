import { Router } from 'express';
import { School } from '../models/School';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { validateGradingScale } from '../services/grading';

const router = Router();

router.use(authenticate);

const PUBLIC_FIELDS = 'name slug code terms currentTerm gradingScale';

// The caller's own school — name/slug/code for the admin UI's public apply
// link, plus the terms and grading scale every role's screens use.
router.get('/', async (req: AuthedRequest, res) => {
  const school = await School.findById(req.auth!.schoolId).select(PUBLIC_FIELDS);
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  res.json(school);
});

// Admin settings: the list of terms, which one is current, and the grading scale.
router.patch('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const { terms, currentTerm, gradingScale } = req.body ?? {};
  const school = await School.findById(req.auth!.schoolId);
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }

  if (terms !== undefined) {
    if (!Array.isArray(terms) || terms.some((t) => typeof t !== 'string' || !t.trim())) {
      res.status(400).json({ error: 'terms must be a list of term names' });
      return;
    }
    const cleaned = [...new Set(terms.map((t: string) => t.trim().replace(/\s+/g, ' ')))];
    if (cleaned.length === 0) {
      res.status(400).json({ error: 'The school needs at least one term' });
      return;
    }
    school.terms = cleaned;
  }

  if (currentTerm !== undefined) school.currentTerm = String(currentTerm).trim();
  if (!school.terms.includes(school.currentTerm)) {
    res.status(400).json({ error: 'currentTerm must be one of the school’s terms' });
    return;
  }

  if (gradingScale !== undefined) {
    const error = validateGradingScale(gradingScale);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    school.gradingScale = gradingScale
      .map((b: { minScore: number; grade: string; remark?: string }) => ({
        minScore: b.minScore,
        grade: b.grade.trim(),
        remark: (b.remark ?? '').trim(),
      }))
      .sort((a: { minScore: number }, b: { minScore: number }) => b.minScore - a.minScore);
  }

  await school.save();
  res.json(await School.findById(school._id).select(PUBLIC_FIELDS));
});

export default router;
