import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Subject } from '../models/Subject';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

describe('Phase 2: grading, parent portal, notifications', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  afterEach(async () => {
    await clearTestDb();
  });

  async function setupSchool() {
    const school = await School.create({ name: 'Grading School', plan: 'pilot', slug: `grading-school-${Date.now()}`, terms: ['2026 T1'], currentTerm: '2026 T1' });
    const passwordHash = await hashPassword('Password123!');
    const admin = await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@grading.school', passwordHash });
    const formTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form T', email: 'form@grading.school', passwordHash });
    const subjectTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Subject T', email: 'subject@grading.school', passwordHash });
    const parent = await User.create({ schoolId: school._id, role: 'parent', name: 'Parent', email: 'parent@grading.school', passwordHash });

    const [maths, english] = await Subject.create([
      { schoolId: school._id, name: 'Mathematics', nameKey: 'mathematics' },
      { schoolId: school._id, name: 'English', nameKey: 'english' },
    ]);
    const klass = await Class.create({
      schoolId: school._id,
      name: 'JSS1',
      formTeacherId: formTeacher._id,
      subjects: [{ subjectId: maths._id, teacherId: subjectTeacher._id }, { subjectId: english._id }],
    });

    const student = await Student.create({
      schoolId: school._id,
      name: 'Kid One',
      dob: '2014-01-01',
      classId: klass._id,
      guardianUserId: parent._id,
      isActive: true,
    });

    const adminToken = await loginAs(school._id.toString(), 'admin@grading.school', 'Password123!');
    const formTeacherToken = await loginAs(school._id.toString(), 'form@grading.school', 'Password123!');
    const subjectTeacherToken = await loginAs(school._id.toString(), 'subject@grading.school', 'Password123!');
    const parentToken = await loginAs(school._id.toString(), 'parent@grading.school', 'Password123!');

    return { school, klass, student, maths, english, adminToken, formTeacherToken, subjectTeacherToken, parentToken };
  }

  it('lets a subject teacher grade only their own subject', async () => {
    const { klass, student, maths, english, subjectTeacherToken } = await setupSchool();

    const okRes = await request(app)
      .post('/api/v1/grades')
      .set('Authorization', `Bearer ${subjectTeacherToken}`)
      .send({
        studentId: student._id.toString(),
        classId: klass._id.toString(),
        subjectId: maths._id.toString(),
        term: '2026 T1',
        caScore: 33,
        examScore: 55,
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.total).toBe(88);
    expect(okRes.body.letterGrade).toBe('A');
    expect(okRes.body.subject).toBe('Mathematics');

    const forbiddenRes = await request(app)
      .post('/api/v1/grades')
      .set('Authorization', `Bearer ${subjectTeacherToken}`)
      .send({
        studentId: student._id.toString(),
        classId: klass._id.toString(),
        subjectId: english._id.toString(),
        term: '2026 T1',
        caScore: 30,
        examScore: 40,
      });
    expect(forbiddenRes.status).toBe(403);
  });

  it('lets the form teacher grade any subject on their class', async () => {
    const { klass, student, english, formTeacherToken } = await setupSchool();

    const res = await request(app)
      .post('/api/v1/grades')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({
        studentId: student._id.toString(),
        classId: klass._id.toString(),
        subjectId: english._id.toString(),
        term: '2026 T1',
        caScore: 38,
        examScore: 54,
      });
    expect(res.status).toBe(200);
  });

  it('notifies the linked guardian of a grade only once the class+term is released', async () => {
    const { klass, student, english, adminToken, formTeacherToken, parentToken } = await setupSchool();

    const postGrade = () =>
      request(app)
        .post('/api/v1/grades')
        .set('Authorization', `Bearer ${formTeacherToken}`)
        .send({
          studentId: student._id.toString(),
          classId: klass._id.toString(),
          subjectId: english._id.toString(),
          term: '2026 T1',
          caScore: 38,
          examScore: 54,
        });

    await postGrade();

    // Not released yet — no grade notification leaks the score to the parent.
    let notifRes = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${parentToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body).toHaveLength(0);

    // School releases the class+term; parents are told results are available.
    await request(app)
      .post('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 T1' });

    notifRes = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${parentToken}`);
    expect(notifRes.body.some((n: { type: string }) => n.type === 'grade_posted')).toBe(true);

    // Subsequent grade edits now do notify with the score.
    await postGrade();
    notifRes = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${parentToken}`);
    expect(notifRes.body.filter((n: { type: string }) => n.type === 'grade_posted').length).toBeGreaterThanOrEqual(2);
  });

  it('a parent can only see their own child, never another student', async () => {
    const { school, klass, parentToken } = await setupSchool();

    const otherStudent = await Student.create({
      schoolId: school._id,
      name: 'Someone Else',
      dob: '2014-01-01',
      classId: klass._id,
      isActive: true,
    });

    const listRes = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${parentToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].name).toBe('Kid One');

    const directRes = await request(app)
      .get(`/api/v1/students/${otherStudent._id.toString()}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(directRes.status).toBe(404);
  });

  it('parent dashboard reports today\'s attendance and recent grades for their child only', async () => {
    const { klass, student, formTeacherToken, parentToken } = await setupSchool();

    const today = new Date().toISOString().slice(0, 10);
    await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ classId: klass._id.toString(), date: today, entries: [{ studentId: student._id.toString(), present: false }] });

    const dashRes = await request(app).get('/api/v1/dashboard/parent').set('Authorization', `Bearer ${parentToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.children).toHaveLength(1);
    expect(dashRes.body.children[0].presentToday).toBe(false);

    const notifRes = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${parentToken}`);
    expect(notifRes.body.some((n: { type: string }) => n.type === 'attendance_absent')).toBe(true);
  });

  it('admin can create a teacher and parent account through the users endpoint', async () => {
    const { adminToken } = await setupSchool();

    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'New Parent', email: 'newparent@grading.school', password: 'NewPass123!', role: 'parent' });

    expect(res.status).toBe(201);
    expect(res.body.role).toBe('parent');
    expect(res.body.passwordHash).toBeUndefined();
  });
});
