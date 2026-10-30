import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

// A subject this class takes. teacherId is the subject teacher; when it's
// empty the form teacher teaches (and grades) it — the usual case in nursery
// and primary classes.
export interface IClassSubject {
  subjectId: Types.ObjectId;
  teacherId?: Types.ObjectId;
}

export interface IClass extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  name: string;
  formTeacherId: Types.ObjectId;
  subjects: IClassSubject[];
  // Legacy: the term now lives on the School (currentTerm). Kept so older
  // records and the PRD's create payload still work.
  term?: string;
}

const classSubjectSchema = new Schema<IClassSubject>(
  {
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const classSchema = new Schema<IClass>({
  name: { type: String, required: true },
  formTeacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  // Subject teachers grade only their own subject and carry no attendance
  // permissions — the daily register stays with the form teacher.
  subjects: { type: [classSubjectSchema], default: [] },
  term: { type: String },
});

classSchema.plugin(tenantScopePlugin);

export const Class = model<IClass>('Class', classSchema);
