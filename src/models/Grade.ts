import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IGrade extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  studentId: Types.ObjectId;
  classId: Types.ObjectId;
  subjectId: Types.ObjectId;
  // Copy of the subject's name for display; kept in sync when an admin
  // renames the subject (routes/subjects.ts).
  subject: string;
  term: string;
  caScore: number;
  examScore: number;
  enteredBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const gradeSchema = new Schema<IGrade>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    subject: { type: String, required: true },
    term: { type: String, required: true },
    // Standard CA/Exam split (no scale was specified anywhere in scope for
    // this build — this mirrors the common CA-out-of-40 + Exam-out-of-60
    // convention shown in the feedback deck's sample result sheet).
    caScore: { type: Number, required: true, min: 0, max: 40 },
    examScore: { type: Number, required: true, min: 0, max: 60 },
    enteredBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

gradeSchema.plugin(tenantScopePlugin);

// One grade per student per subject per term per class; re-entering updates it.
gradeSchema.index({ schoolId: 1, studentId: 1, classId: 1, subjectId: 1, term: 1 }, { unique: true });

export const Grade = model<IGrade>('Grade', gradeSchema);
