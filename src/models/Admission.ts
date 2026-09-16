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
  // Absent for the initial "Applied" entry of a public self-submission —
  // there is no staff actor for that step (see routes/public.ts).
  changedBy?: Types.ObjectId;
}

export interface IGuardianDetails {
  name?: string;
  profession?: string;
  lga?: string;
  nationality?: string;
  phone?: string;
  email?: string;
  relationship?: string;
}

// The full registration form captured at the Approved → Registered step
// (mirrors the school's paper form). Document images are stored inline as
// base64 data URIs — no external file storage in this build.
export interface IRegistrationDetails {
  dob?: Date;
  gender?: 'Male' | 'Female';
  placeOfBirth?: string;
  nationality?: string;
  healthIssues?: string;
  residentialAddress?: string;
  father?: IGuardianDetails;
  mother?: IGuardianDetails;
  guardian?: IGuardianDetails;
  passportPhoto?: string;
  birthCertificate?: string;
  registrationNumber?: string;
  submittedAt?: Date;
}

export type AdmissionSource = 'admin' | 'public';

export interface IAdmission extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  applicantName: string;
  status: AdmissionStatus;
  statusHistory: IStatusHistoryEntry[];
  guardianName?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  registration?: IRegistrationDetails;
  // Whether this application was created by staff in the admin UI, or
  // submitted directly by a parent via the public /apply/:slug link.
  source: AdmissionSource;
  createdAt: Date;
}

const statusHistorySchema = new Schema<IStatusHistoryEntry>(
  {
    status: { type: String, enum: ADMISSION_STATUSES, required: true },
    changedAt: { type: Date, required: true, default: Date.now },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const guardianDetailsSchema = new Schema<IGuardianDetails>(
  {
    name: { type: String },
    profession: { type: String },
    lga: { type: String },
    nationality: { type: String },
    phone: { type: String },
    email: { type: String },
    relationship: { type: String },
  },
  { _id: false }
);

const registrationDetailsSchema = new Schema<IRegistrationDetails>(
  {
    dob: { type: Date },
    gender: { type: String, enum: ['Male', 'Female'] },
    placeOfBirth: { type: String },
    nationality: { type: String },
    healthIssues: { type: String },
    residentialAddress: { type: String },
    father: { type: guardianDetailsSchema },
    mother: { type: guardianDetailsSchema },
    guardian: { type: guardianDetailsSchema },
    passportPhoto: { type: String },
    birthCertificate: { type: String },
    registrationNumber: { type: String },
    submittedAt: { type: Date },
  },
  { _id: false }
);

const admissionSchema = new Schema<IAdmission>({
  applicantName: { type: String, required: true },
  status: { type: String, enum: ADMISSION_STATUSES, required: true, default: 'Applied' },
  statusHistory: { type: [statusHistorySchema], default: [] },
  // Contact details for the applicant's parent/guardian, captured any time
  // before Active (not required at Applied — a school may take a walk-in
  // application before full contact details are on file).
  guardianName: { type: String },
  guardianPhone: { type: String },
  guardianEmail: { type: String },
  registration: { type: registrationDetailsSchema },
  source: { type: String, enum: ['admin', 'public'], required: true, default: 'admin' },
  createdAt: { type: Date, default: Date.now },
});

admissionSchema.plugin(tenantScopePlugin);

export const Admission = model<IAdmission>('Admission', admissionSchema);
