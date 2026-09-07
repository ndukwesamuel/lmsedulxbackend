import { Router } from 'express';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { getDashboardSummary, getTeacherDashboard, getParentDashboard } from '../services/dashboard';

const router = Router();

router.use(authenticate);

router.get('/summary', requireRole('admin'), async (req: AuthedRequest, res) => {
  const summary = await getDashboardSummary(req.auth!.schoolId);
  res.json(summary);
});

router.get('/teacher', requireRole('teacher'), async (req: AuthedRequest, res) => {
  const summary = await getTeacherDashboard(req.auth!.schoolId, req.auth!.userId);
  res.json(summary);
});

router.get('/parent', requireRole('parent'), async (req: AuthedRequest, res) => {
  const summary = await getParentDashboard(req.auth!.schoolId, req.auth!.userId);
  res.json(summary);
});

export default router;
