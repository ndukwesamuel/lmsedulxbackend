import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

// The school's master list of subjects. Classes pick from this list, and
// grades reference a subject by id, so "Maths" vs "Mathematics" can't split
// one subject's results in two.
export interface ISubject extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  name: string;
  // Lower-cased name, used only for the uniqueness check.
  nameKey: string;
  code?: string;
  // Inactive subjects stay on old results but can't be added to classes or
  // graded any more.
  isActive: boolean;
  createdAt: Date;
}

const subjectSchema = new Schema<ISubject>({
  name: { type: String, required: true, trim: true },
  nameKey: { type: String, required: true },
  code: { type: String, trim: true },
  isActive: { type: Boolean, required: true, default: true },
  createdAt: { type: Date, default: Date.now },
});

subjectSchema.plugin(tenantScopePlugin);
subjectSchema.index({ schoolId: 1, nameKey: 1 }, { unique: true });

export function subjectNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const Subject = model<ISubject>('Subject', subjectSchema);
