import { Router } from 'express';
import { School } from '../models/School';
import { authenticate, AuthedRequest } from '../middleware/authenticate';

const router = Router();

router.use(authenticate);

// The caller's own school (name/slug/code) — used by the admin UI to build
// the shareable public application link (/apply/:slug).
router.get('/', async (req: AuthedRequest, res) => {
  const school = await School.findById(req.auth!.schoolId).select('name slug code');
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  res.json(school);
});

export default router;
