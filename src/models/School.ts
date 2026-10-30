import { Schema, model, Document, Types } from 'mongoose';

export interface IGradeBand {
  minScore: number;
  grade: string;
  remark: string;
}

// The common Nigerian (WAEC-style) 100-point scale. Schools can edit this
// from Settings; it's only the starting point for a new school.
export const DEFAULT_GRADING_SCALE: IGradeBand[] = [
  { minScore: 70, grade: 'A', remark: 'Excellent' },
  { minScore: 60, grade: 'B', remark: 'Very Good' },
  { minScore: 50, grade: 'C', remark: 'Good' },
  { minScore: 45, grade: 'D', remark: 'Fair' },
  { minScore: 40, grade: 'E', remark: 'Pass' },
  { minScore: 0, grade: 'F', remark: 'Fail' },
];

export const DEFAULT_TERM = '2026 Term 1';

export interface ISchool extends Document {
  _id: Types.ObjectId;
  name: string;
  address?: string;
  plan: string;
  // Short prefix for generated registration numbers, e.g. "SMIS" → SMIS/2026/0001.
  code: string;
  // URL-safe identifier for the public "apply" link: /apply/:slug
  slug: string;
  // Set false by a platform admin to suspend the school: its users can't log
  // in and its public apply link stops working. Data is kept untouched.
  isActive: boolean;
  // The terms the school has opened, e.g. "2025/2026 First Term". Grades,
  // conduct and result releases must use one of these, so a typo can't
  // quietly create a separate term.
  terms: string[];
  currentTerm: string;
  gradingScale: IGradeBand[];
  createdAt: Date;
}

const gradeBandSchema = new Schema<IGradeBand>(
  {
    minScore: { type: Number, required: true, min: 0, max: 100 },
    grade: { type: String, required: true },
    remark: { type: String, default: '' },
  },
  { _id: false }
);

const schoolSchema = new Schema<ISchool>({
  name: { type: String, required: true },
  address: { type: String },
  plan: { type: String, required: true, default: 'pilot' },
  code: { type: String, required: true, default: 'SCH' },
  slug: { type: String, required: true, unique: true },
  isActive: { type: Boolean, required: true, default: true },
  terms: { type: [String], default: () => [DEFAULT_TERM] },
  currentTerm: { type: String, default: DEFAULT_TERM },
  gradingScale: { type: [gradeBandSchema], default: () => DEFAULT_GRADING_SCALE.map((b) => ({ ...b })) },
  createdAt: { type: Date, default: Date.now },
});

export const School = model<ISchool>('School', schoolSchema);
