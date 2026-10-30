import { Schema, model, Document, Types } from 'mongoose';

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
  createdAt: Date;
}

const schoolSchema = new Schema<ISchool>({
  name: { type: String, required: true },
  address: { type: String },
  plan: { type: String, required: true, default: 'pilot' },
  code: { type: String, required: true, default: 'SCH' },
  slug: { type: String, required: true, unique: true },
  isActive: { type: Boolean, required: true, default: true },
  createdAt: { type: Date, default: Date.now },
});

export const School = model<ISchool>('School', schoolSchema);
