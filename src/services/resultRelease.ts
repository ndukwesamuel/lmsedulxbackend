import { Types } from 'mongoose';
import { ResultRelease } from '../models/ResultRelease';

export type ResultStatus = 'released' | 'withheld' | 'not_released';

export async function isResultReleased(
  schoolId: Types.ObjectId | string,
  classId: Types.ObjectId | string,
  term: string
): Promise<boolean> {
  const release = await ResultRelease.findOne({ schoolId, classId, term });
  return Boolean(release);
}

/** Whether this pupil's parent may see the class+term results. */
export async function resultStatusFor(
  schoolId: Types.ObjectId | string,
  classId: Types.ObjectId | string,
  term: string,
  studentId: Types.ObjectId | string
): Promise<ResultStatus> {
  const release = await ResultRelease.findOne({ schoolId, classId, term }).select('withheldStudentIds');
  if (!release) return 'not_released';
  return release.withheldStudentIds.some((id) => id.toString() === studentId.toString()) ? 'withheld' : 'released';
}
