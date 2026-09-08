import { Router } from 'express';
import { Announcement } from '../models/Announcement';
import { User } from '../models/User';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { notify } from '../services/notify';

const router = Router();

router.use(authenticate);

// Admin broadcasts (e.g. term start, schedule changes) to every parent in
// the school as an in-app notification, and the announcement itself is
// listed for everyone (GET below).
router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const { title, message } = req.body ?? {};

  if (!title || !message) {
    res.status(400).json({ error: 'title and message are required' });
    return;
  }

  const announcement = await Announcement.create({ schoolId, title, message, createdBy: req.auth!.userId });

  const parents = await User.find({ schoolId, role: 'parent' });
  await Promise.all(parents.map((p) => notify(schoolId, p._id, 'announcement', `${title}: ${message}`)));

  res.status(201).json(announcement);
});

router.get('/', async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const announcements = await Announcement.find({ schoolId }).sort({ createdAt: -1 }).limit(50);
  res.json(announcements);
});

export default router;
