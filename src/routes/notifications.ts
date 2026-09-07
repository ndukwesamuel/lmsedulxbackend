import { Router } from 'express';
import { Notification } from '../models/Notification';
import { authenticate, AuthedRequest } from '../middleware/authenticate';

const router = Router();

router.use(authenticate);

router.get('/', async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const notifications = await Notification.find({ schoolId, userId: req.auth!.userId }).sort({ createdAt: -1 });
  res.json(notifications);
});

router.patch('/:id/read', async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, schoolId, userId: req.auth!.userId },
    { $set: { read: true } },
    { new: true }
  );
  if (!notification) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  res.json(notification);
});

export default router;
