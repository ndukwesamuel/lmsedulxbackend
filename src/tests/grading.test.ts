import { Types } from 'mongoose';
import { isAuthorizedToGrade, letterGrade } from '../services/grading';
import { IClass } from '../models/Class';

function makeClass(overrides: Partial<IClass> = {}): IClass {
  return {
    formTeacherId: new Types.ObjectId(),
    subjectTeachers: [],
    ...overrides,
  } as IClass;
}

describe('letterGrade', () => {
  it.each([
    [95, 'A'],
    [90, 'A'],
    [85, 'B'],
    [80, 'B'],
    [75, 'C'],
    [70, 'C'],
    [65, 'D'],
    [60, 'D'],
    [59, 'F'],
    [0, 'F'],
  ])('maps score %d to grade %s', (score, expected) => {
    expect(letterGrade(score)).toBe(expected);
  });
});

describe('isAuthorizedToGrade', () => {
  const formTeacherId = new Types.ObjectId();
  const subjectTeacherId = new Types.ObjectId();
  const otherTeacherId = new Types.ObjectId();

  const klass = makeClass({
    formTeacherId,
    subjectTeachers: [{ teacherId: subjectTeacherId, subject: 'Mathematics' }],
  });

  it('allows the form teacher to grade any subject', () => {
    expect(isAuthorizedToGrade(klass, formTeacherId.toString(), 'Mathematics')).toBe(true);
    expect(isAuthorizedToGrade(klass, formTeacherId.toString(), 'English')).toBe(true);
  });

  it('allows a subject teacher to grade only their own subject', () => {
    expect(isAuthorizedToGrade(klass, subjectTeacherId.toString(), 'Mathematics')).toBe(true);
    expect(isAuthorizedToGrade(klass, subjectTeacherId.toString(), 'English')).toBe(false);
  });

  it('denies a teacher with no relationship to the class', () => {
    expect(isAuthorizedToGrade(klass, otherTeacherId.toString(), 'Mathematics')).toBe(false);
  });
});
