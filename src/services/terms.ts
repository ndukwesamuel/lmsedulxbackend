import { Types } from 'mongoose';
import { School, DEFAULT_TERM } from '../models/School';

export async function getCurrentTerm(schoolId: Types.ObjectId | string): Promise<string> {
  const school = await School.findById(schoolId).select('currentTerm');
  return school?.currentTerm ?? DEFAULT_TERM;
}

/** Grades, conduct and releases must use a term the school has opened. */
export async function isSchoolTerm(schoolId: Types.ObjectId | string, term: string): Promise<boolean> {
  const school = await School.findById(schoolId).select('terms');
  return Boolean(school?.terms.includes(term));
}
