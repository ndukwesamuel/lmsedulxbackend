import { Schema } from 'mongoose';

/**
 * Fail-closed tenant isolation: every read/write query on a plugged schema
 * must include an explicit schoolId filter, or it throws instead of running.
 * This turns "forgot to scope a query" from a silent cross-tenant leak into
 * a hard error at query time.
 */
const SCOPED_QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndRemove',
  'countDocuments',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
];

export function tenantScopePlugin(schema: Schema): void {
  schema.add({
    schoolId: { type: Schema.Types.ObjectId, ref: 'School', required: true, index: true },
  });

  SCOPED_QUERY_OPS.forEach((op) => {
    schema.pre(op as any, function (this: any, next) {
      const filter = typeof this.getFilter === 'function' ? this.getFilter() : this._conditions;
      if (!filter || filter.schoolId === undefined || filter.schoolId === null) {
        return next(new Error(`Tenant scope violation: query "${op}" on "${this.model?.modelName}" is missing a schoolId filter`));
      }
      next();
    });
  });

  schema.pre('save', function (this: any, next) {
    if (!this.schoolId) {
      return next(new Error(`Tenant scope violation: document on "${this.constructor?.modelName}" is missing schoolId`));
    }
    next();
  });
}
