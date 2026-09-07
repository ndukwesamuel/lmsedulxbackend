import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export const ADMISSION_STATUSES = [
  'Applied',
  'Reviewed',
  'Interview',
  'Approved',
  'Registered',
  'Active',
  'Rejected',
  'Not Admitted',
  'Withdrawn',
] as const;

export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number];

export interface IStatusHistoryEntry {
  status: AdmissionStatus;
  changedAt: Date;
  changedBy: Types.ObjectId;
}

export interface IAdmission extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  applicantName: string;
  status: AdmissionStatus;
  statusHistory: IStatusHistoryEntry[];
  createdAt: Date;
}

const statusHistorySchema = new Schema<IStatusHistoryEntry>(
  {
    status: { type: String, enum: ADMISSION_STATUSES, required: true },
    changedAt: { type: Date, required: true, default: Date.now },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false }
);

const admissionSchema = new Schema<IAdmission>({
  applicantName: { type: String, required: true },
  status: { type: String, enum: ADMISSION_STATUSES, required: true, default: 'Applied' },
  statusHistory: { type: [statusHistorySchema], default: [] },
  createdAt: { type: Date, default: Date.now },
});

admissionSchema.plugin(tenantScopePlugin);

export const Admission = model<IAdmission>('Admission', admissionSchema);
