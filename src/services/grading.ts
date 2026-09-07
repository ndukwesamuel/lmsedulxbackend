import { IClass } from '../models/Class';

// No grading scale was specified anywhere in scope for this build — this is
// a reasonable default (standard 5-band percentage scale), not a business
// rule handed down. Flag with the school if a different scale is required.
export function letterGrade(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Mirrors the attendance permission model (PRD 4.4): the class's form
 * teacher, or an admin, may act on any subject. A subject teacher may only
 * grade the specific subject they're attached to on that class — this is
 * the "subject-level grading" the PRD flagged as a future permission check
 * (see Class.ts's subjectTeachers comment).
 */
export function isAuthorizedToGrade(klass: IClass, teacherId: string, subject: string): boolean {
  if (klass.formTeacherId.toString() === teacherId) return true;
  return klass.subjectTeachers.some((st) => st.teacherId.toString() === teacherId && st.subject === subject);
}
