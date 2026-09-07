import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface ISubjectTeacher {
  teacherId: Types.ObjectId;
  subject: string;
}

export interface IClass extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  name: string;
  formTeacherId: Types.ObjectId;
  subjectTeachers: ISubjectTeacher[];
  term: string;
}

const subjectTeacherSchema = new Schema<ISubjectTeacher>(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    subject: { type: String, required: true },
  },
  { _id: false }
);

const classSchema = new Schema<IClass>({
  name: { type: String, required: true },
  formTeacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  // Subject teachers are attached for Phase 2 (grading); they carry no
  // attendance permissions yet. Revisit this once subject-level grading lands.
  subjectTeachers: { type: [subjectTeacherSchema], default: [] },
  term: { type: String, required: true },
});

classSchema.plugin(tenantScopePlugin);

export const Class = model<IClass>('Class', classSchema);
