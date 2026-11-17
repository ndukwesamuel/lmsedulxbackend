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

describe('Holding back individual pupils’ results', () => {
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
    const school = await School.create({ name: 'Hold School', plan: 'pilot', slug: `hold-${Date.now()}` });
    const passwordHash = await hashPassword('Password123!');
    await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@h.school', passwordHash });
    const teacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'T', email: 't@h.school', passwordHash });
    const paid = await User.create({ schoolId: school._id, role: 'parent', name: 'Paid Parent', email: 'paid@h.school', passwordHash });
    const owing = await User.create({ schoolId: school._id, role: 'parent', name: 'Owing Parent', email: 'owing@h.school', passwordHash });
    const maths = await Subject.create({ schoolId: school._id, name: 'Mathematics', nameKey: 'mathematics' });
    const [klass, other] = await Class.create([
      { schoolId: school._id, name: 'Primary 1', formTeacherId: teacher._id, subjects: [{ subjectId: maths._id }] },
      { schoolId: school._id, name: 'Primary 2', formTeacherId: teacher._id },
    ]);
    const [ada, bayo] = await Student.create([
      { schoolId: school._id, name: 'Ada', dob: '2018-01-01', classId: klass._id, guardianUserId: paid._id, isActive: true },
      { schoolId: school._id, name: 'Bayo', dob: '2018-01-01', classId: klass._id, guardianUserId: owing._id, isActive: true },
    ]);
    const elsewhere = await Student.create({ schoolId: school._id, name: 'Chi', dob: '2018-01-01', classId: other._id, isActive: true });
    for (const s of [ada, bayo]) {
      await Grade.create({
        schoolId: school._id, studentId: s._id, classId: klass._id, subjectId: maths._id, subject: 'Mathematics',
        term: '2026 Term 1', caScore: 30, examScore: 40, enteredBy: teacher._id,
      });
    }
    const schoolId = school._id.toString();
    return {
      klass,
      ada,
      bayo,
      elsewhere,
      maths,
      adminToken: await loginAs(schoolId, 'admin@h.school', 'Password123!'),
      teacherToken: await loginAs(schoolId, 't@h.school', 'Password123!'),
      paidToken: await loginAs(schoolId, 'paid@h.school', 'Password123!'),
      owingToken: await loginAs(schoolId, 'owing@h.school', 'Password123!'),
    };
  }

  const card = (token: string, studentId: string) =>
    request(app).get(`/api/v1/report-cards/${studentId}?term=2026 Term 1`).set('Authorization', `Bearer ${token}`);
  const notifications = async (token: string) =>
    (await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${token}`)).body as { message: string }[];

  it('releases the class but holds back one pupil, then lets them through', async () => {
    const { klass, ada, bayo, elsewhere, maths, adminToken, teacherToken, paidToken, owingToken } = await setup();

    const badHold = await request(app)
      .post('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 Term 1', withheldStudentIds: [elsewhere._id.toString()] });
    expect(badHold.status).toBe(400);

    const rel = await request(app)
      .post('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 Term 1', withheldStudentIds: [bayo._id.toString()] });
    expect(rel.status).toBe(201);

    // Ada's parent sees the result and was told; Bayo's parent sees "withheld" and wasn't.
    const adaCard = await card(paidToken, ada._id.toString());
    expect(adaCard.body).toMatchObject({ released: true, withheld: false, totalScore: 70, average: 70 });
    expect(adaCard.body.student.className).toBe('Primary 1');
    expect((await notifications(paidToken)).some((n) => n.message.includes('Ada'))).toBe(true);

    const bayoCard = await card(owingToken, bayo._id.toString());
    expect(bayoCard.body).toMatchObject({ released: false, withheld: true, subjects: [] });
    expect(await notifications(owingToken)).toHaveLength(0);
    const bayoGrades = await request(app).get(`/api/v1/grades?studentId=${bayo._id}`).set('Authorization', `Bearer ${owingToken}`);
    expect(bayoGrades.body).toHaveLength(0);
    const dash = await request(app).get('/api/v1/dashboard/parent').set('Authorization', `Bearer ${owingToken}`);
    expect(dash.body.children[0].recentGrades).toHaveLength(0);

    // Editing Bayo's score while held back doesn't leak it in a notification.
    await request(app)
      .post('/api/v1/grades/bulk')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        classId: klass._id.toString(), subjectId: maths._id.toString(), term: '2026 Term 1',
        entries: [{ studentId: bayo._id.toString(), caScore: 35, examScore: 40 }],
      });
    expect(await notifications(owingToken)).toHaveLength(0);

    // Staff still see the held-back result, marked as withheld.
    const staffView = await card(adminToken, bayo._id.toString());
    expect(staffView.body).toMatchObject({ released: false, withheld: true });
    expect(staffView.body.subjects).toHaveLength(1);

    // Fees paid: the admin lets Bayo through, and the parent is told.
    const patch = await request(app)
      .patch('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 Term 1', withheldStudentIds: [] });
    expect(patch.status).toBe(200);
    expect((await card(owingToken, bayo._id.toString())).body).toMatchObject({ released: true, withheld: false });
    expect((await notifications(owingToken)).some((n) => n.message.includes('Bayo'))).toBe(true);
  });

  it('cannot change held-back pupils before the class is released', async () => {
    const { klass, bayo, adminToken } = await setup();
    const res = await request(app)
      .patch('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 Term 1', withheldStudentIds: [bayo._id.toString()] });
    expect(res.status).toBe(404);
  });
});
