import { Schema, model, Document, Types } from 'mongoose';

// Eduxl staff who run the platform itself (the "super admin"). Deliberately a
// separate model from User: a platform admin belongs to no school, so it can't
// carry the tenant-scoping plugin, and keeping it out of the users collection
// means no school-scoped query can ever return or modify one.
export interface IPlatformAdmin extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
}

const platformAdminSchema = new Schema<IPlatformAdmin>({
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, trim: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  isActive: { type: Boolean, required: true, default: true },
  createdAt: { type: Date, default: Date.now },
});

export const PlatformAdmin = model<IPlatformAdmin>('PlatformAdmin', platformAdminSchema);
