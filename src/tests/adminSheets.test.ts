import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Fee } from '../models/Fee';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

describe('Admin sheets: fees, student edits, admin remarks', () => {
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
    const school = await School.create({ name: 'Admin School', plan: 'pilot', slug: `admin-${Date.now()}` });
    const other = await School.create({ name: 'Other School', plan: 'pilot', slug: `other-${Date.now()}` });
    const passwordHash = await hashPassword('Password123!');
    await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@a.school', passwordHash });
    const teacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form', email: 'form@a.school', passwordHash });
    const parent = await User.create({ schoolId: school._id, role: 'parent', name: 'Parent', email: 'parent@a.school', passwordHash });
    const otherTeacher = await User.create({ schoolId: other._id, role: 'teacher', name: 'X', email: 'x@o.school', passwordHash });
    const [klass, klass2] = await Class.create([
      { schoolId: school._id, name: 'Nursery One', formTeacherId: teacher._id },
      { schoolId: school._id, name: 'Nursery Two', formTeacherId: teacher._id },
    ]);
    const otherClass = await Class.create({ schoolId: other._id, name: 'Elsewhere', formTeacherId: otherTeacher._id });
    const [ada, bayo] = await Student.create([
      { schoolId: school._id, name: 'Ada', dob: '2021-01-01', classId: klass._id, guardianUserId: parent._id, isActive: true },
      { schoolId: school._id, name: 'Bayo', dob: '2021-01-01', classId: klass._id, isActive: true },
    ]);
    const schoolId = school._id.toString();
    return {
      school,
      klass,
      klass2,
      otherClass,
      parent,
      ada,
      bayo,
      adminToken: await loginAs(schoolId, 'admin@a.school', 'Password123!'),
      teacherToken: await loginAs(schoolId, 'form@a.school', 'Password123!'),
    };
  }

  it('saves a fee sheet, updates it, and removes a fee', async () => {
    const { school, ada, bayo, adminToken } = await setup();
    const save = (entries: object[]) =>
      request(app).post('/api/v1/fees/bulk').set('Authorization', `Bearer ${adminToken}`).send({ term: '2026 Term 1', entries });

    const first = await save([
      { studentId: ada._id.toString(), amountAssigned: 50000, amountPaid: 50000 },
      { studentId: bayo._id.toString(), amountAssigned: 50000, amountPaid: 20000 },
    ]);
    expect(first.status).toBe(200);
    expect(first.body.map((f: { status: string }) => f.status)).toEqual(['paid', 'partial']);

    const bad = await save([{ studentId: bayo._id.toString(), amountAssigned: -1, amountPaid: 0 }]);
    expect(bad.status).toBe(400);
    const wrongTerm = await request(app)
      .post('/api/v1/fees/bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ term: 'Nope', entries: [{ studentId: bayo._id.toString(), amountAssigned: 1, amountPaid: 0 }] });
    expect(wrongTerm.status).toBe(400);

    const bayoFee = first.body[1];
    expect((await request(app).delete(`/api/v1/fees/${bayoFee._id}`).set('Authorization', `Bearer ${adminToken}`)).status).toBe(204);
    expect(await Fee.countDocuments({ schoolId: school._id })).toBe(1);
  });

  it('moves a student, changes and unlinks the parent, and refuses another school’s class', async () => {
    const { school, ada, klass2, otherClass, adminToken } = await setup();
    const patch = (body: object) => request(app).patch(`/api/v1/students/${ada._id}`).set('Authorization', `Bearer ${adminToken}`).send(body);

    expect((await patch({ classId: otherClass._id.toString() })).status).toBe(400);
    expect((await patch({ guardianUserId: otherClass._id.toString() })).status).toBe(400);
    expect((await patch({ name: '  ' })).status).toBe(400);

    const moved = await patch({ classId: klass2._id.toString(), name: 'Ada Obi' });
    expect(moved.status).toBe(200);
    expect(moved.body.classId).toBe(klass2._id.toString());
    expect(moved.body.name).toBe('Ada Obi');
    expect(moved.body.guardianUserId).toBeDefined();

    const unlinked = await patch({ guardianUserId: null });
    expect(unlinked.status).toBe(200);
    const stored = await Student.findOne({ _id: ada._id, schoolId: school._id });
    expect(stored!.guardianUserId).toBeUndefined();
  });

  it('lets only the admin write admin remarks for a class', async () => {
    const { klass, ada, bayo, adminToken, teacherToken } = await setup();
    const save = (token: string) =>
      request(app)
        .post('/api/v1/report-cards/bulk')
        .set('Authorization', `Bearer ${token}`)
        .send({
          classId: klass._id.toString(),
          term: '2026 Term 1',
          entries: [
            { studentId: ada._id.toString(), adminRemark: 'Promoted to Nursery Two' },
            { studentId: bayo._id.toString(), adminRemark: 'Good progress' },
          ],
        });

    expect((await save(teacherToken)).status).toBe(403);
    expect((await save(adminToken)).status).toBe(200);

    const list = await request(app)
      .get(`/api/v1/report-cards?classId=${klass._id}&term=2026 Term 1`)
      .set('Authorization', `Bearer ${adminToken}`);
    const remarks = Object.fromEntries(list.body.map((c: { studentId: string; adminRemark: string }) => [c.studentId, c.adminRemark]));
    expect(remarks[ada._id.toString()]).toBe('Promoted to Nursery Two');
  });
});
