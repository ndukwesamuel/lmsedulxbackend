import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IAttendanceLog extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  studentId: Types.ObjectId;
  classId: Types.ObjectId;
  date: Date;
  present: boolean;
  markedBy: Types.ObjectId;
}

const attendanceLogSchema = new Schema<IAttendanceLog>({
  studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
  classId: { type: Schema.Types.ObjectId, ref: 'Class', required: true },
  // Date-only, normalized to UTC midnight. See PRD 12b: no school timezone
  // handling in MVP — flag if the pilot school's timezone could shift the
  // calendar day.
  date: { type: Date, required: true },
  present: { type: Boolean, required: true },
  markedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
});

attendanceLogSchema.plugin(tenantScopePlugin);

// One entry per student per class per day.
attendanceLogSchema.index({ schoolId: 1, studentId: 1, classId: 1, date: 1 }, { unique: true });

export const AttendanceLog = model<IAttendanceLog>('AttendanceLog', attendanceLogSchema);
