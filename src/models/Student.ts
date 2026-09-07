import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IStudent extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  name: string;
  dob: Date;
  classId: Types.ObjectId;
  guardianUserId?: Types.ObjectId;
  admissionId?: Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
}

const studentSchema = new Schema<IStudent>({
  name: { type: String, required: true },
  dob: { type: Date, required: true },
  classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
  guardianUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  admissionId: { type: Schema.Types.ObjectId, ref: 'Admission' },
  isActive: { type: Boolean, required: true, default: true },
  createdAt: { type: Date, default: Date.now },
});

studentSchema.plugin(tenantScopePlugin);

export const Student = model<IStudent>('Student', studentSchema);
