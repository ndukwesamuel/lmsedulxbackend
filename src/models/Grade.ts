import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IGrade extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  studentId: Types.ObjectId;
  classId: Types.ObjectId;
  subject: string;
  term: string;
  score: number;
  enteredBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const gradeSchema = new Schema<IGrade>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
    subject: { type: String, required: true },
    term: { type: String, required: true },
    // 0-100 raw score; letter grade is derived, not stored (see services/grading.ts).
    score: { type: Number, required: true, min: 0, max: 100 },
    enteredBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

gradeSchema.plugin(tenantScopePlugin);

// One grade per student per subject per term per class; re-entering updates it.
gradeSchema.index({ schoolId: 1, studentId: 1, classId: 1, subject: 1, term: 1 }, { unique: true });

export const Grade = model<IGrade>('Grade', gradeSchema);
