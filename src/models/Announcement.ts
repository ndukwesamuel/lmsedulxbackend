import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IAnnouncement extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  title: string;
  message: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}

const announcementSchema = new Schema<IAnnouncement>({
  title: { type: String, required: true },
  message: { type: String, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

announcementSchema.plugin(tenantScopePlugin);

export const Announcement = model<IAnnouncement>('Announcement', announcementSchema);
