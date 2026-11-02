import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Subject } from '../models/Subject';
import { Grade } from '../models/Grade';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

describe('Score sheet: save many, delete, class conduct', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  afterEach(async () => {
    await clearTestDb();
  });

  async function setup() {
    const school = await School.create({ name: 'Sheet School', plan: 'pilot', slug: `sheet-${Date.now()}` });
    const passwordHash = await hashPassword('Password123!');
    const formTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form', email: 'form@sheet.school', passwordHash });
    const mathsTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Maths', email: 'maths@sheet.school', passwordHash });
    const [maths, english] = await Subject.create([
      { schoolId: school._id, name: 'Mathematics', nameKey: 'mathematics' },
      { schoolId: school._id, name: 'English', nameKey: 'english' },
    ]);
    const klass = await Class.create({
      schoolId: school._id,
      name: 'Nursery Two',
      formTeacherId: formTeacher._id,
      subjects: [{ subjectId: maths._id, teacherId: mathsTeacher._id }, { subjectId: english._id }],
    });
    const [ada, bayo] = await Student.create([
      { schoolId: school._id, name: 'Ada', dob: '2021-01-01', classId: klass._id, isActive: true },
      { schoolId: school._id, name: 'Bayo', dob: '2021-01-01', classId: klass._id, isActive: true },
    ]);
    const schoolId = school._id.toString();
    return {
      school,
      klass,
      maths,
      english,
      ada,
      bayo,
      formToken: await loginAs(schoolId, 'form@sheet.school', 'Password123!'),
      mathsToken: await loginAs(schoolId, 'maths@sheet.school', 'Password123!'),
    };
  }

  it('saves a whole subject at once, and updates on a second save', async () => {
    const { klass, english, ada, bayo, formToken } = await setup();
    const save = (entries: object[]) =>
      request(app)
        .post('/api/v1/grades/bulk')
        .set('Authorization', `Bearer ${formToken}`)
        .send({ classId: klass._id.toString(), subjectId: english._id.toString(), term: '2026 Term 1', entries });

    const first = await save([
      { studentId: ada._id.toString(), caScore: 30, examScore: 45 },
      { studentId: bayo._id.toString(), caScore: 20, examScore: 25 },
    ]);
    expect(first.status).toBe(200);
    expect(first.body.map((g: { total: number; letterGrade: string }) => [g.total, g.letterGrade])).toEqual([
      [75, 'A'],
      [45, 'D'],
    ]);

    await save([{ studentId: bayo._id.toString(), caScore: 35, examScore: 30 }]);
    const list = await request(app)
      .get(`/api/v1/grades?classId=${klass._id}&term=2026 Term 1`)
      .set('Authorization', `Bearer ${formToken}`);
    expect(list.body).toHaveLength(2);
    expect(list.body.find((g: { studentId: string }) => g.studentId === bayo._id.toString()).total).toBe(65);
  });

  it('saves nothing if any row is invalid', async () => {
    const { school, klass, english, ada, bayo, formToken } = await setup();
    const res = await request(app)
      .post('/api/v1/grades/bulk')
      .set('Authorization', `Bearer ${formToken}`)
      .send({
        classId: klass._id.toString(),
        subjectId: english._id.toString(),
        term: '2026 Term 1',
        entries: [
          { studentId: ada._id.toString(), caScore: 30, examScore: 45 },
          { studentId: bayo._id.toString(), caScore: 41, examScore: 45 },
        ],
      });
    expect(res.status).toBe(400);
    expect(await Grade.countDocuments({ schoolId: school._id })).toBe(0);
  });

  it('lets a subject teacher save and delete only their own subject', async () => {
    const { school, klass, maths, english, ada, mathsToken, formToken } = await setup();
    const body = (subjectId: string) => ({
      classId: klass._id.toString(),
      subjectId,
      term: '2026 Term 1',
      entries: [{ studentId: ada._id.toString(), caScore: 30, examScore: 45 }],
    });

    expect((await request(app).post('/api/v1/grades/bulk').set('Authorization', `Bearer ${mathsToken}`).send(body(english._id.toString()))).status).toBe(403);
    const saved = await request(app).post('/api/v1/grades/bulk').set('Authorization', `Bearer ${mathsToken}`).send(body(maths._id.toString()));
    expect(saved.status).toBe(200);

    const english1 = await request(app).post('/api/v1/grades/bulk').set('Authorization', `Bearer ${formToken}`).send(body(english._id.toString()));
    const englishId = english1.body[0]._id;
    expect((await request(app).delete(`/api/v1/grades/${englishId}`).set('Authorization', `Bearer ${mathsToken}`)).status).toBe(403);

    const del = await request(app).delete(`/api/v1/grades/${saved.body[0]._id}`).set('Authorization', `Bearer ${mathsToken}`);
    expect(del.status).toBe(204);
    expect(await Grade.countDocuments({ schoolId: school._id })).toBe(1);

    expect((await request(app).delete(`/api/v1/grades/${saved.body[0]._id}`).set('Authorization', `Bearer ${mathsToken}`)).status).toBe(404);
  });

  it('loads and saves conduct for the whole class (form teacher only)', async () => {
    const { klass, ada, bayo, formToken, mathsToken } = await setup();
    const save = (token: string, entries: object[]) =>
      request(app)
        .post('/api/v1/report-cards/bulk')
        .set('Authorization', `Bearer ${token}`)
        .send({ classId: klass._id.toString(), term: '2026 Term 1', entries });

    expect((await save(mathsToken, [{ studentId: ada._id.toString(), conductRating: 'Good' }])).status).toBe(403);

    const ok = await save(formToken, [
      { studentId: ada._id.toString(), conductRating: 'Excellent', teacherComment: 'Doing very well' },
      { studentId: bayo._id.toString(), conductRating: 'Fair', teacherComment: '' },
    ]);
    expect(ok.status).toBe(200);

    // Clearing a rating removes it.
    await save(formToken, [{ studentId: bayo._id.toString(), conductRating: '' }]);

    const list = await request(app)
      .get(`/api/v1/report-cards?classId=${klass._id}&term=2026 Term 1`)
      .set('Authorization', `Bearer ${formToken}`);
    expect(list.status).toBe(200);
    const byStudent = Object.fromEntries(list.body.map((c: { studentId: string }) => [c.studentId, c]));
    expect(byStudent[ada._id.toString()]).toMatchObject({ conductRating: 'Excellent', teacherComment: 'Doing very well' });
    expect(byStudent[bayo._id.toString()].conductRating).toBeUndefined();

    expect((await request(app).get(`/api/v1/report-cards?classId=${klass._id}&term=2026 Term 1`).set('Authorization', `Bearer ${mathsToken}`)).status).toBe(403);
  });
});
