import { Types } from 'mongoose';
import { IClass } from '../models/Class';
import { School, IGradeBand, DEFAULT_GRADING_SCALE } from '../models/School';

/** Bands sorted highest first; the first band the score reaches wins. */
export function gradeBandFor(score: number, scale: IGradeBand[] = DEFAULT_GRADING_SCALE): IGradeBand {
  const sorted = [...scale].sort((a, b) => b.minScore - a.minScore);
  return sorted.find((b) => score >= b.minScore) ?? sorted[sorted.length - 1];
}

export function letterGrade(score: number, scale: IGradeBand[] = DEFAULT_GRADING_SCALE): string {
  return gradeBandFor(score, scale).grade;
}

export async function getGradingScale(schoolId: Types.ObjectId | string): Promise<IGradeBand[]> {
  const school = await School.findById(schoolId).select('gradingScale');
  return school?.gradingScale?.length ? school.gradingScale : DEFAULT_GRADING_SCALE;
}

/**
 * Returns an error message, or null if the scale is usable: every band has a
 * grade, minimum scores are unique whole numbers in 0-100, and one band
 * starts at 0 so every score gets a grade.
 */
export function validateGradingScale(scale: unknown): string | null {
  if (!Array.isArray(scale) || scale.length === 0) return 'gradingScale must be a non-empty list of bands';
  const mins = new Set<number>();
  for (const band of scale) {
    if (!band || typeof band.grade !== 'string' || !band.grade.trim()) return 'Every band needs a grade';
    if (!Number.isInteger(band.minScore) || band.minScore < 0 || band.minScore > 100) {
      return 'Every band needs a whole-number minScore between 0 and 100';
    }
    if (mins.has(band.minScore)) return 'Two bands cannot start at the same score';
    mins.add(band.minScore);
  }
  if (!mins.has(0)) return 'One band must start at 0 so every score gets a grade';
  return null;
}

export function findClassSubject(klass: IClass, subjectId: string) {
  return klass.subjects.find((s) => s.subjectId.toString() === subjectId);
}

export function teachesOnClass(klass: IClass, teacherId: string): boolean {
  return klass.formTeacherId.toString() === teacherId || klass.subjects.some((s) => s.teacherId?.toString() === teacherId);
}

/**
 * The subject has to be one this class takes. The class's form teacher may
 * grade any of its subjects; a subject teacher may grade only the subject
 * they're assigned to.
 */
export function isAuthorizedToGrade(klass: IClass, teacherId: string, subjectId: string): boolean {
  const entry = findClassSubject(klass, subjectId);
  if (!entry) return false;
  if (klass.formTeacherId.toString() === teacherId) return true;
  return entry.teacherId?.toString() === teacherId;
}
