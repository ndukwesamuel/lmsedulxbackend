import { Types } from 'mongoose';
import { Subject } from '../models/Subject';
import { User } from '../models/User';
import { IClassSubject } from '../models/Class';

type Result = { subjects: IClassSubject[] } | { error: string };

/**
 * Validates a class's subject list from a request body:
 * [{ subjectId, teacherId? }]. Each subject must be an active subject of
 * this school and appear once; a teacher, if given, must be an active
 * teacher of this school.
 */
export async function parseClassSubjects(schoolId: Types.ObjectId | string, input: unknown): Promise<Result> {
  if (input === undefined) return { subjects: [] };
  if (!Array.isArray(input)) return { error: 'subjects must be a list of { subjectId, teacherId? }' };

  const subjectIds: string[] = [];
  const teacherIds = new Set<string>();
  for (const entry of input) {
    const subjectId = entry?.subjectId;
    if (typeof subjectId !== 'string' || !Types.ObjectId.isValid(subjectId)) return { error: 'Every subject needs a valid subjectId' };
    if (subjectIds.includes(subjectId)) return { error: 'A subject can only be added to a class once' };
    subjectIds.push(subjectId);
    if (entry.teacherId) {
      if (typeof entry.teacherId !== 'string' || !Types.ObjectId.isValid(entry.teacherId)) return { error: 'Invalid teacherId' };
      teacherIds.add(entry.teacherId);
    }
  }

  const [subjectCount, teacherCount] = await Promise.all([
    Subject.countDocuments({ schoolId, _id: { $in: subjectIds }, isActive: true }),
    User.countDocuments({ schoolId, _id: { $in: [...teacherIds] }, role: 'teacher', isActive: { $ne: false } }),
  ]);
  if (subjectCount !== subjectIds.length) return { error: 'Every subject must be an active subject in this school' };
  if (teacherCount !== teacherIds.size) return { error: 'Every subject teacher must be an active teacher in this school' };

  return {
    subjects: input.map((entry: { subjectId: string; teacherId?: string }) => ({
      subjectId: new Types.ObjectId(entry.subjectId),
      ...(entry.teacherId ? { teacherId: new Types.ObjectId(entry.teacherId) } : {}),
    })),
  };
}
