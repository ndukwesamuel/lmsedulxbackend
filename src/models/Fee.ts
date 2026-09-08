import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IFee extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  studentId: Types.ObjectId;
  term: string;
  amountAssigned: number;
  amountPaid: number;
  createdAt: Date;
  updatedAt: Date;
}

const feeSchema = new Schema<IFee>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    term: { type: String, required: true },
    amountAssigned: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true }
);

feeSchema.plugin(tenantScopePlugin);

// One fee record per student per term; re-assigning updates it.
feeSchema.index({ schoolId: 1, studentId: 1, term: 1 }, { unique: true });

export const Fee = model<IFee>('Fee', feeSchema);
