import { Types } from 'mongoose';
import { gradeBandFor, isAuthorizedToGrade, letterGrade, validateGradingScale } from '../services/grading';
import { IClass } from '../models/Class';

function makeClass(overrides: Partial<IClass> = {}): IClass {
  return {
    formTeacherId: new Types.ObjectId(),
    subjects: [],
    ...overrides,
  } as IClass;
}

describe('letterGrade (default Nigerian scale)', () => {
  it.each([
    [100, 'A'],
    [70, 'A'],
    [69, 'B'],
    [60, 'B'],
    [59, 'C'],
    [50, 'C'],
    [49, 'D'],
    [45, 'D'],
    [44, 'E'],
    [40, 'E'],
    [39, 'F'],
    [0, 'F'],
  ])('maps score %d to grade %s', (score, expected) => {
    expect(letterGrade(score)).toBe(expected);
  });

  it('gives the band remark alongside the grade', () => {
    expect(gradeBandFor(65)).toEqual({ minScore: 60, grade: 'B', remark: 'Very Good' });
  });

  it('uses a school’s own scale when given one, in any order', () => {
    const scale = [
      { minScore: 0, grade: 'Fail', remark: '' },
      { minScore: 50, grade: 'Pass', remark: '' },
    ];
    expect(letterGrade(49, scale)).toBe('Fail');
    expect(letterGrade(50, scale)).toBe('Pass');
  });
});

describe('validateGradingScale', () => {
  it('accepts a scale with a band starting at 0', () => {
    expect(validateGradingScale([{ minScore: 0, grade: 'F' }, { minScore: 50, grade: 'P' }])).toBeNull();
  });

  it.each([
    [[], 'empty'],
    [[{ minScore: 50, grade: 'P' }], 'no band at 0'],
    [[{ minScore: 0, grade: 'F' }, { minScore: 0, grade: 'G' }], 'duplicate start'],
    [[{ minScore: 0, grade: '' }], 'blank grade'],
    [[{ minScore: 0, grade: 'F' }, { minScore: 101, grade: 'X' }], 'out of range'],
  ])('rejects a bad scale (%#: %s)', (scale) => {
    expect(validateGradingScale(scale)).not.toBeNull();
  });
});

describe('isAuthorizedToGrade', () => {
  const formTeacherId = new Types.ObjectId();
  const subjectTeacherId = new Types.ObjectId();
  const otherTeacherId = new Types.ObjectId();
  const maths = new Types.ObjectId();
  const english = new Types.ObjectId();
  const notOnClass = new Types.ObjectId();

  const klass = makeClass({
    formTeacherId,
    subjects: [{ subjectId: maths, teacherId: subjectTeacherId }, { subjectId: english }],
  });

  it('allows the form teacher to grade any subject on the class', () => {
    expect(isAuthorizedToGrade(klass, formTeacherId.toString(), maths.toString())).toBe(true);
    expect(isAuthorizedToGrade(klass, formTeacherId.toString(), english.toString())).toBe(true);
  });

  it('allows a subject teacher to grade only their own subject', () => {
    expect(isAuthorizedToGrade(klass, subjectTeacherId.toString(), maths.toString())).toBe(true);
    expect(isAuthorizedToGrade(klass, subjectTeacherId.toString(), english.toString())).toBe(false);
  });

  it('refuses a subject the class does not take, even for the form teacher', () => {
    expect(isAuthorizedToGrade(klass, formTeacherId.toString(), notOnClass.toString())).toBe(false);
  });

  it('denies a teacher with no relationship to the class', () => {
    expect(isAuthorizedToGrade(klass, otherTeacherId.toString(), maths.toString())).toBe(false);
  });
});
