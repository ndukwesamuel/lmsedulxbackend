import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export const CONDUCT_RATINGS = ['Excellent', 'Good', 'Fair', 'Needs Improvement'] as const;
export type ConductRating = (typeof CONDUCT_RATINGS)[number];

// Holds the per-student-per-term summary that sits alongside subject grades:
// the form teacher's conduct rating + comment, and an admin's separate
// remark. Grades themselves stay in the Grade collection (per-subject);
// this is the one row per student/term that isn't subject-scoped.
export interface IReportCard extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  studentId: Types.ObjectId;
  classId: Types.ObjectId;
  term: string;
  conductRating?: ConductRating;
  teacherComment?: string;
  teacherCommentBy?: Types.ObjectId;
  adminRemark?: string;
  adminRemarkBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const reportCardSchema = new Schema<IReportCard>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
    term: { type: String, required: true },
    conductRating: { type: String, enum: CONDUCT_RATINGS },
    teacherComment: { type: String },
    teacherCommentBy: { type: Schema.Types.ObjectId, ref: 'User' },
    adminRemark: { type: String },
    adminRemarkBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

reportCardSchema.plugin(tenantScopePlugin);

reportCardSchema.index({ schoolId: 1, studentId: 1, term: 1 }, { unique: true });

export const ReportCard = model<IReportCard>('ReportCard', reportCardSchema);
