import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export type UserRole = 'admin' | 'teacher' | 'parent';

export interface IUser extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  role: UserRole;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
}

const userSchema = new Schema<IUser>({
  role: { type: String, enum: ['admin', 'teacher', 'parent'], required: true },
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  // Soft delete, same rule as students: removed accounts are deactivated,
  // never hard-deleted, so grades/attendance/history that reference them stay intact.
  isActive: { type: Boolean, required: true, default: true },
  createdAt: { type: Date, default: Date.now },
});

userSchema.plugin(tenantScopePlugin);

// Email unique per school, not globally unique.
userSchema.index({ schoolId: 1, email: 1 }, { unique: true });

export const User = model<IUser>('User', userSchema);
