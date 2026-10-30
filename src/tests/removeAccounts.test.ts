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

describe('Removing students, teachers and parents (admin only)', () => {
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
    const school = await School.create({ name: 'Remove School', plan: 'pilot', slug: `remove-school-${Date.now()}` });
    const passwordHash = await hashPassword('Password123!');
    const admin = await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@remove.school', passwordHash });
    const formTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Form T', email: 'form@remove.school', passwordHash });
    const subjectTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'Subject T', email: 'subject@remove.school', passwordHash });
    const parent = await User.create({ schoolId: school._id, role: 'parent', name: 'Parent', email: 'parent@remove.school', passwordHash });

    const klass = await Class.create({
      schoolId: school._id,
      name: 'JSS1',
      formTeacherId: formTeacher._id,
      subjects: [{ subjectId: (await Subject.create({ schoolId: school._id, name: 'Mathematics', nameKey: 'mathematics' }))._id, teacherId: subjectTeacher._id }],
    });

    const student = await Student.create({
      schoolId: school._id,
      name: 'Kid One',
      dob: '2014-01-01',
      classId: klass._id,
      guardianUserId: parent._id,
      isActive: true,
    });

    const schoolId = school._id.toString();
    const adminToken = await loginAs(schoolId, 'admin@remove.school', 'Password123!');
    const subjectTeacherToken = await loginAs(schoolId, 'subject@remove.school', 'Password123!');
    const parentToken = await loginAs(schoolId, 'parent@remove.school', 'Password123!');

    return { school, admin, formTeacher, subjectTeacher, parent, klass, student, adminToken, subjectTeacherToken, parentToken };
  }

  it('removes a parent: hidden from lists, unlinked from children, and locked out immediately', async () => {
    const { school, parent, student, adminToken, parentToken } = await setupSchool();

    const res = await request(app).delete(`/api/v1/users/${parent._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const list = await request(app).get('/api/v1/users?role=parent').set('Authorization', `Bearer ${adminToken}`);
    expect(list.body).toHaveLength(0);

    const updated = await Student.findOne({ _id: student._id, schoolId: school._id });
    expect(updated!.guardianUserId).toBeUndefined();

    // Existing token stops working, and a fresh login is refused.
    const meRes = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${parentToken}`);
    expect(meRes.status).toBe(401);
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'parent@remove.school', password: 'Password123!' });
    expect(loginRes.status).toBe(401);
  });

  it('removes a subject teacher and hands their subject back to the form teacher', async () => {
    const { school, subjectTeacher, klass, adminToken } = await setupSchool();

    const res = await request(app).delete(`/api/v1/users/${subjectTeacher._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const updated = await Class.findOne({ _id: klass._id, schoolId: school._id });
    expect(updated!.subjects).toHaveLength(1);
    expect(updated!.subjects[0].teacherId).toBeUndefined();
  });

  it('refuses to remove a form teacher until the class is reassigned', async () => {
    const { formTeacher, subjectTeacher, klass, adminToken } = await setupSchool();

    const blocked = await request(app).delete(`/api/v1/users/${formTeacher._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/JSS1/);

    const reassign = await request(app)
      .patch(`/api/v1/classes/${klass._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ formTeacherId: subjectTeacher._id.toString() });
    expect(reassign.status).toBe(200);
    expect(reassign.body.formTeacherId).toBe(subjectTeacher._id.toString());

    const ok = await request(app).delete(`/api/v1/users/${formTeacher._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
  });

  it('will not remove an admin account', async () => {
    const { admin, adminToken } = await setupSchool();
    const res = await request(app).delete(`/api/v1/users/${admin._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });

  it('only an admin can remove accounts, students, or change a form teacher', async () => {
    const { parent, student, klass, subjectTeacher, subjectTeacherToken, parentToken } = await setupSchool();

    for (const token of [subjectTeacherToken, parentToken]) {
      const delUser = await request(app).delete(`/api/v1/users/${parent._id}`).set('Authorization', `Bearer ${token}`);
      expect(delUser.status).toBe(403);
      const delStudent = await request(app).delete(`/api/v1/students/${student._id}`).set('Authorization', `Bearer ${token}`);
      expect(delStudent.status).toBe(403);
      const patchClass = await request(app)
        .patch(`/api/v1/classes/${klass._id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ formTeacherId: subjectTeacher._id.toString() });
      expect(patchClass.status).toBe(403);
    }
  });

  it('re-adding a removed email reactivates that account', async () => {
    const { parent, adminToken } = await setupSchool();
    await request(app).delete(`/api/v1/users/${parent._id}`).set('Authorization', `Bearer ${adminToken}`);

    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Parent Again', email: 'parent@remove.school', password: 'NewPass123!', role: 'parent' });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(parent._id.toString());

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'parent@remove.school', password: 'NewPass123!' });
    expect(loginRes.status).toBe(200);
  });

  it('a removed student disappears from the student list but the record is kept', async () => {
    const { school, student, adminToken } = await setupSchool();

    const res = await request(app).delete(`/api/v1/students/${student._id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const list = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${adminToken}`);
    expect(list.body).toHaveLength(0);

    const stored = await Student.findOne({ _id: student._id, schoolId: school._id });
    expect(stored!.isActive).toBe(false);
  });
});
