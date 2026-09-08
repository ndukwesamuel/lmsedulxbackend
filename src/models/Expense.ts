import { Schema, model, Document, Types } from 'mongoose';
import { tenantScopePlugin } from '../middleware/tenantScopePlugin';

export interface IExpense extends Document {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  category: string;
  description: string;
  amount: number;
  date: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
}

const expenseSchema = new Schema<IExpense>({
  category: { type: String, required: true },
  description: { type: String, required: true },
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, required: true, default: Date.now },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

expenseSchema.plugin(tenantScopePlugin);

export const Expense = model<IExpense>('Expense', expenseSchema);
