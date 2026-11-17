import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

// One row per class+term that the school has released to parents. Absence of
// a row means results for that class+term are still hidden from the parent
// portal (see routes/reportCards.ts and routes/grades.ts).
export interface IResultRelease extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  classId: Types.ObjectId;
  term: string;
  releasedBy: Types.ObjectId;
  releasedAt: Date;
  // Pupils whose results are held back even though the class is released —
  // e.g. until outstanding fees are paid. Their parents see "withheld".
  withheldStudentIds: Types.ObjectId[];
}

const resultReleaseSchema = new Schema<IResultRelease>({
  classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
  term: { type: String, required: true },
  releasedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  releasedAt: { type: Date, required: true, default: Date.now },
  withheldStudentIds: { type: [Schema.Types.ObjectId], ref: 'Student', default: [] },
});

resultReleaseSchema.plugin(tenantScopePlugin);
resultReleaseSchema.index({ schoolId: 1, classId: 1, term: 1 }, { unique: true });

export const ResultRelease = model<IResultRelease>('ResultRelease', resultReleaseSchema);
