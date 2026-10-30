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

describe('Phase 3: finance, conduct/comments, announcements', () => {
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
    const school = await School.create({ name: 'Finance School', plan: 'pilot', slug: `finance-school-${Date.now()}`, terms: ['2026 T1'], currentTerm: '2026 T1' });
    const passwordHash = await hashPassword('Password123!');
    const admin = await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@fin.school', passwordHash });
    const formTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form T', email: 'form@fin.school', passwordHash });
    const otherTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Other T', email: 'other@fin.school', passwordHash });
    const parent = await User.create({ schoolId: school._id, role: 'parent', name: 'Parent', email: 'parent@fin.school', passwordHash });

    const klass = await Class.create({
      schoolId: school._id,
      name: 'JSS1',
      term: '2026 T1',
      formTeacherId: formTeacher._id,
    });

    const student = await Student.create({
      schoolId: school._id,
      name: 'Kid One',
      dob: '2014-01-01',
      classId: klass._id,
      guardianUserId: parent._id,
      isActive: true,
    });

    const adminToken = await loginAs(school._id.toString(), 'admin@fin.school', 'Password123!');
    const formTeacherToken = await loginAs(school._id.toString(), 'form@fin.school', 'Password123!');
    const otherTeacherToken = await loginAs(school._id.toString(), 'other@fin.school', 'Password123!');
    const parentToken = await loginAs(school._id.toString(), 'parent@fin.school', 'Password123!');

    const maths = await Subject.create({ schoolId: school._id, name: 'Math', nameKey: 'math' });
    klass.subjects = [{ subjectId: maths._id }];
    await klass.save();

    return { school, klass, student, maths, adminToken, formTeacherToken, otherTeacherToken, parentToken };
  }

  it('assigns a fee, records payment, and computes status', async () => {
    const { student, adminToken } = await setupSchool();

    const assignRes = await request(app)
      .post('/api/v1/fees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: student._id.toString(), term: '2026 T1', amountAssigned: 50000 });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.status).toBe('unpaid');

    const payRes = await request(app)
      .patch(`/api/v1/fees/${assignRes.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaid: 20000 });
    expect(payRes.body.status).toBe('partial');

    const fullPayRes = await request(app)
      .patch(`/api/v1/fees/${assignRes.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaid: 50000 });
    expect(fullPayRes.body.status).toBe('paid');
  });

  it('rolls fee income and expenses into the admin dashboard totals', async () => {
    const { student, adminToken } = await setupSchool();

    const fee = await request(app)
      .post('/api/v1/fees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: student._id.toString(), term: '2026 T1', amountAssigned: 50000 });
    await request(app)
      .patch(`/api/v1/fees/${fee.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaid: 30000 });

    await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ category: 'Supplies', description: 'Chalk', amount: 5000 });

    const dashRes = await request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.body.finance.totalIncome).toBe(30000);
    expect(dashRes.body.finance.totalExpense).toBe(5000);
    expect(dashRes.body.studentsPerClass).toEqual([{ classId: expect.any(String), name: 'JSS1', count: 1 }]);
  });

  it('only the form teacher (or admin) can set conduct/comment; other teachers are rejected', async () => {
    const { klass, student, formTeacherToken, otherTeacherToken } = await setupSchool();

    const forbidden = await request(app)
      .patch('/api/v1/report-cards')
      .set('Authorization', `Bearer ${otherTeacherToken}`)
      .send({ studentId: student._id.toString(), classId: klass._id.toString(), term: '2026 T1', conductRating: 'Good' });
    expect(forbidden.status).toBe(403);

    const ok = await request(app)
      .patch('/api/v1/report-cards')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({
        studentId: student._id.toString(),
        classId: klass._id.toString(),
        term: '2026 T1',
        conductRating: 'Excellent',
        teacherComment: 'Doing great',
      });
    expect(ok.status).toBe(200);
    expect(ok.body.conductRating).toBe('Excellent');
  });

  it('rejects an invalid conduct rating', async () => {
    const { klass, student, formTeacherToken } = await setupSchool();

    const res = await request(app)
      .patch('/api/v1/report-cards')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ studentId: student._id.toString(), classId: klass._id.toString(), term: '2026 T1', conductRating: 'Terrible' });
    expect(res.status).toBe(400);
  });

  it('builds a full result card combining grades, conduct, admin remark, and attendance', async () => {
    const { klass, student, maths, adminToken, formTeacherToken, parentToken } = await setupSchool();

    await request(app)
      .post('/api/v1/grades')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ studentId: student._id.toString(), classId: klass._id.toString(), subjectId: maths._id.toString(), term: '2026 T1', caScore: 35, examScore: 50 });

    await request(app)
      .patch('/api/v1/report-cards')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ studentId: student._id.toString(), classId: klass._id.toString(), term: '2026 T1', conductRating: 'Good', teacherComment: 'Solid term' });

    await request(app)
      .patch(`/api/v1/report-cards/${student._id.toString()}/admin-remark`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ term: '2026 T1', adminRemark: 'Approved for promotion' });

    await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ classId: klass._id.toString(), date: '2026-02-01', entries: [{ studentId: student._id.toString(), present: true }] });

    // The school releases this class + term so the parent can see the results.
    await request(app)
      .post('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 T1' });

    const res = await request(app)
      .get(`/api/v1/report-cards/${student._id.toString()}?term=2026 T1`)
      .set('Authorization', `Bearer ${parentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.released).toBe(true);
    expect(res.body.subjects).toEqual([{ subject: 'Math', caScore: 35, examScore: 50, total: 85, letterGrade: 'A', remark: 'Excellent' }]);
    expect(res.body.conductRating).toBe('Good');
    expect(res.body.teacherComment).toBe('Solid term');
    expect(res.body.adminRemark).toBe('Approved for promotion');
    expect(res.body.attendance.daysPresent).toBe(1);
  });

  it('a parent cannot view another child\'s result card', async () => {
    const { school, klass, parentToken } = await setupSchool();
    const otherStudent = await Student.create({ schoolId: school._id, name: 'Someone Else', dob: '2014-01-01', classId: klass._id, isActive: true });

    const res = await request(app)
      .get(`/api/v1/report-cards/${otherStudent._id.toString()}?term=2026 T1`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(res.status).toBe(403);
  });

  it('an admin announcement fans out an in-app notification to every parent', async () => {
    const { adminToken, parentToken } = await setupSchool();

    const res = await request(app)
      .post('/api/v1/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'New Term', message: 'Resumption is Sept 15.' });
    expect(res.status).toBe(201);

    const notifRes = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${parentToken}`);
    expect(notifRes.body.some((n: { type: string; message: string }) => n.type === 'announcement' && n.message.includes('Resumption'))).toBe(true);

    const listRes = await request(app).get('/api/v1/announcements').set('Authorization', `Bearer ${parentToken}`);
    expect(listRes.body).toHaveLength(1);
  });

  it('computes per-student attendance rate for a class', async () => {
    const { klass, student, formTeacherToken } = await setupSchool();

    await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({ classId: klass._id.toString(), date: '2026-02-01', entries: [{ studentId: student._id.toString(), present: true }] });
    await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${formTeacherToken}`)
      .send({
        classId: klass._id.toString(),
        date: '2026-02-02',
        entries: [{ studentId: student._id.toString(), present: false, comment: 'Sick with flu' }],
      });

    const res = await request(app)
      .get(`/api/v1/attendance/summary?classId=${klass._id.toString()}`)
      .set('Authorization', `Bearer ${formTeacherToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { studentId: student._id.toString(), name: 'Kid One', daysPresent: 1, totalDays: 2, attendanceRate: 50 },
    ]);
  });
});
