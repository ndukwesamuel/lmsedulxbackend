import { Types } from 'mongoose';
import { Notification, NotificationType } from '../models/Notification';

// In-app notifications only — no email/SMS provider was configured for this
// build, so "parent notifications" here means an inbox inside the app
// (GET /api/v1/notifications), not a push/SMS/email delivery.
export async function notify(
  schoolId: string | Types.ObjectId,
  userId: string | Types.ObjectId,
  type: NotificationType,
  message: string
): Promise<void> {
  await Notification.create({ schoolId, userId, type, message });
}
