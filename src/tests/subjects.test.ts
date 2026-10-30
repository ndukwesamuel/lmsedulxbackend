import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Grade } from '../models/Grade';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

describe('Subjects, class subjects, and school settings', () => {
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
    const school = await School.create({ name: 'Subject School', plan: 'pilot', slug: `subject-school-${Date.now()}` });
    const passwordHash = await hashPassword('Password123!');
    await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@subj.school', passwordHash });
    const formTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form T', email: 'form@subj.school', passwordHash });
    const subjectTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Subject T', email: 'subject@subj.school', passwordHash });
    const klass = await Class.create({ schoolId: school._id, name: 'Nursery Two', formTeacherId: formTeacher._id });
    const student = await Student.create({ schoolId: school._id, name: 'Kid', dob: '2021-01-01', classId: klass._id, isActive: true });

    const schoolId = school._id.toString();
    return {
      school,
      klass,
      student,
      formTeacher,
      subjectTeacher,
      adminToken: await loginAs(schoolId, 'admin@subj.school', 'Password123!'),
      formTeacherToken: await loginAs(schoolId, 'form@subj.school', 'Password123!'),
      subjectTeacherToken: await loginAs(schoolId, 'subject@subj.school', 'Password123!'),
    };
  }

  it('gives a new school a default term and the Nigerian grading scale', async () => {
    const { formTeacherToken } = await setup();
    const res = await request(app).get('/api/v1/school').set('Authorization', `Bearer ${formTeacherToken}`);
    expect(res.status).toBe(200);
    expect(res.body.terms).toEqual(['2026 Term 1']);
    expect(res.body.currentTerm).toBe('2026 Term 1');
    expect(res.body.gradingScale[0]).toEqual({ minScore: 70, grade: 'A', remark: 'Excellent' });
  });

  it('lets an admin manage terms and the grading scale, with validation', async () => {
    const { adminToken, formTeacherToken } = await setup();

    const forbidden = await request(app).patch('/api/v1/school').set('Authorization', `Bearer ${formTeacherToken}`).send({ terms: ['X'] });
    expect(forbidden.status).toBe(403);

    const badCurrent = await request(app)
      .patch('/api/v1/school')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ terms: ['2025/2026 First Term'], currentTerm: 'Nope' });
    expect(badCurrent.status).toBe(400);

    const ok = await request(app)
      .patch('/api/v1/school')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        terms: ['2025/2026 First Term', ' 2025/2026  Second Term '],
        currentTerm: '2025/2026 Second Term',
        gradingScale: [
          { minScore: 0, grade: 'F', remark: 'Fail' },
          { minScore: 75, grade: 'A', remark: 'Distinction' },
        ],
      });
    expect(ok.status).toBe(200);
    expect(ok.body.terms).toEqual(['2025/2026 First Term', '2025/2026 Second Term']);
    expect(ok.body.currentTerm).toBe('2025/2026 Second Term');
    expect(ok.body.gradingScale.map((b: { grade: string }) => b.grade)).toEqual(['A', 'F']);

    const badScale = await request(app)
      .patch('/api/v1/school')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ gradingScale: [{ minScore: 50, grade: 'P' }] });
    expect(badScale.status).toBe(400);
  });

  it('creates subjects once per school, case-insensitively', async () => {
    const { adminToken, formTeacherToken } = await setup();

    const created = await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${adminToken}`).send({ name: ' Mathematics ' });
    expect(created.status).toBe(201);
    expect(created.body.name).toBe('Mathematics');

    const dup = await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${adminToken}`).send({ name: 'mathematics' });
    expect(dup.status).toBe(409);

    const teacherCreate = await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${formTeacherToken}`).send({ name: 'English' });
    expect(teacherCreate.status).toBe(403);

    const list = await request(app).get('/api/v1/subjects').set('Authorization', `Bearer ${formTeacherToken}`);
    expect(list.body.map((s: { name: string }) => s.name)).toEqual(['Mathematics']);
  });

  it('assigns subjects to a class and grades only those subjects', async () => {
    const { school, klass, student, subjectTeacher, adminToken, formTeacherToken, subjectTeacherToken } = await setup();
    const maths = (await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${adminToken}`).send({ name: 'Mathematics' })).body;
    const english = (await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${adminToken}`).send({ name: 'English' })).body;
    const phonics = (await request(app).post('/api/v1/subjects').set('Authorization', `Bearer ${adminToken}`).send({ name: 'Phonics' })).body;

    const dupOnClass = await request(app)
      .put(`/api/v1/classes/${klass._id}/subjects`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ subjects: [{ subjectId: maths._id }, { subjectId: maths._id }] });
    expect(dupOnClass.status).toBe(400);

    const assigned = await request(app)
      .put(`/api/v1/classes/${klass._id}/subjects`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ subjects: [{ subjectId: maths._id, teacherId: subjectTeacher._id.toString() }, { subjectId: english._id }] });
    expect(assigned.status).toBe(200);
    expect(assigned.body.subjects).toHaveLength(2);

    // The subject teacher now sees the class.
    const theirClasses = await request(app).get('/api/v1/classes').set('Authorization', `Bearer ${subjectTeacherToken}`);
    expect(theirClasses.body.map((c: { name: string }) => c.name)).toEqual(['Nursery Two']);

    const grade = (subjectId: string, token: string, term = '2026 Term 1') =>
      request(app)
        .post('/api/v1/grades')
        .set('Authorization', `Bearer ${token}`)
        .send({ studentId: student._id.toString(), classId: klass._id.toString(), subjectId, term, caScore: 30, examScore: 35 });

    // Phonics isn't on this class — even the form teacher can't grade it.
    expect((await grade(phonics._id, formTeacherToken)).status).toBe(400);
    // A term the school hasn't opened is refused.
    expect((await grade(english._id, formTeacherToken, '2026 term 1')).status).toBe(400);
    // The subject teacher can't grade English (form teacher's subject).
    expect((await grade(english._id, subjectTeacherToken)).status).toBe(403);

    const ok = await grade(maths._id, subjectTeacherToken);
    expect(ok.status).toBe(200);
    expect(ok.body.total).toBe(65);
    expect(ok.body.letterGrade).toBe('B');

    // Renaming the subject updates the name on existing grades.
    await request(app).patch(`/api/v1/subjects/${maths._id}`).set('Authorization', `Bearer ${adminToken}`).send({ name: 'Numeracy' });
    const stored = await Grade.findOne({ schoolId: school._id, subjectId: maths._id });
    expect(stored!.subject).toBe('Numeracy');

    // Deactivating takes it off the class but keeps the grade.
    await request(app).patch(`/api/v1/subjects/${maths._id}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
    const updated = await Class.findOne({ _id: klass._id, schoolId: school._id });
    expect(updated!.subjects.map((s) => s.subjectId.toString())).toEqual([english._id]);
    expect(await Grade.countDocuments({ schoolId: school._id, subjectId: maths._id })).toBe(1);
  });

});
