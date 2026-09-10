import { Types } from 'mongoose';
import { ResultRelease } from '../models/ResultRelease';

export async function isResultReleased(
  schoolId: Types.ObjectId | string,
  classId: Types.ObjectId | string,
  term: string
): Promise<boolean> {
  const release = await ResultRelease.findOne({ schoolId, classId, term });
  return Boolean(release);
}
