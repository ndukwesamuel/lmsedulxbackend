import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export type NotificationType = 'attendance_absent' | 'grade_posted' | 'admission_status' | 'announcement';

export interface INotification extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  message: string;
  read: boolean;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['attendance_absent', 'grade_posted', 'admission_status', 'announcement'], required: true },
  message: { type: String, required: true },
  read: { type: Boolean, required: true, default: false },
  createdAt: { type: Date, default: Date.now },
});

notificationSchema.plugin(tenantScopePlugin);

export const Notification = model<INotification>('Notification', notificationSchema);
