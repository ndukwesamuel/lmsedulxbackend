import { Schema, model, Document, Types } from 'mongoose';

export interface ISchool extends Document {
  _id: Types.ObjectId;
  name: string;
  address?: string;
  plan: string;
  createdAt: Date;
}

const schoolSchema = new Schema<ISchool>({
  name: { type: String, required: true },
  address: { type: String },
  plan: { type: String, required: true, default: 'pilot' },
  createdAt: { type: Date, default: Date.now },
});

export const School = model<ISchool>('School', schoolSchema);
