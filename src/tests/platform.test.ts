import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { PlatformAdmin } from '../models/PlatformAdmin';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function login(email: string, password: string) {
  return request(app).post('/api/v1/auth/login').send({ email, password });
}

describe('Platform (Eduxl super admin)', () => {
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
    const passwordHash = await hashPassword('Password123!');
    await PlatformAdmin.create({ name: 'Eduxl Ops', email: 'ops@eduxl.test', passwordHash });
    const school = await School.create({ name: 'Alpha School', plan: 'pilot', slug: 'alpha' });
    await User.create({ schoolId: school._id, role: 'admin', name: 'Alpha Admin', email: 'admin@alpha.test', passwordHash });
    const teacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'T', email: 'teacher@alpha.test', passwordHash });
    const otherTeacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'T2', email: 'teacher2@alpha.test', passwordHash });
    const mine = await Class.create({ schoolId: school._id, name: 'Mine', term: 'T1', formTeacherId: teacher._id, subjectTeachers: [] });
    const theirs = await Class.create({ schoolId: school._id, name: 'Theirs', term: 'T1', formTeacherId: otherTeacher._id, subjectTeachers: [] });
    const myStudent = await Student.create({ schoolId: school._id, name: 'Mine Kid', dob: '2015-01-01', classId: mine._id, isActive: true });
    const otherStudent = await Student.create({ schoolId: school._id, name: 'Their Kid', dob: '2015-01-01', classId: theirs._id, isActive: true });

    const platformToken = (await login('ops@eduxl.test', 'Password123!')).body.token as string;
    const adminToken = (await login('admin@alpha.test', 'Password123!')).body.token as string;
    const teacherToken = (await login('teacher@alpha.test', 'Password123!')).body.token as string;
    return { school, platformToken, adminToken, teacherToken, myStudent, otherStudent };
  }

  it('logs a super admin in with role superadmin and no school', async () => {
    await setup();
    const res = await login('ops@eduxl.test', 'Password123!');
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('superadmin');
    expect(res.body.user.schoolId).toBeNull();

    const bad = await login('ops@eduxl.test', 'wrong-password');
    expect(bad.status).toBe(401);
  });

  it('lists every school with counts, but rejects school tokens', async () => {
    const { platformToken, adminToken, teacherToken } = await setup();
    const res = await request(app).get('/api/v1/platform/schools').set('Authorization', `Bearer ${platformToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ name: 'Alpha School', isActive: true, students: 2, admins: 1, teachers: 2, parents: 0 });

    for (const token of [adminToken, teacherToken]) {
      const denied = await request(app).get('/api/v1/platform/schools').set('Authorization', `Bearer ${token}`);
      expect(denied.status).toBe(401);
    }
    const anon = await request(app).get('/api/v1/platform/schools');
    expect(anon.status).toBe(401);
  });

  it("can't use a platform token on school routes", async () => {
    const { platformToken } = await setup();
    const res = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${platformToken}`);
    expect(res.status).toBe(401);
  });

  it('onboards a new school with its first admin, isolated from other schools', async () => {
    const { platformToken } = await setup();
    const res = await request(app)
      .post('/api/v1/platform/schools')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ name: 'Beta Academy', code: 'bta', adminName: 'Beta Admin', adminEmail: 'Admin@Beta.test', adminPassword: 'BetaPass123!' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Beta Academy', code: 'BTA', slug: 'beta-academy', admins: 1, students: 0 });

    const betaLogin = await login('admin@beta.test', 'BetaPass123!');
    expect(betaLogin.status).toBe(200);
    expect(betaLogin.body.user.schoolId).toBe(res.body._id);
    const students = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${betaLogin.body.token}`);
    expect(students.body).toEqual([]);

    const dup = await request(app)
      .post('/api/v1/platform/schools')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ name: 'Beta Academy', code: 'BTA', adminName: 'X', adminEmail: 'x@beta.test', adminPassword: 'BetaPass123!' });
    expect(dup.status).toBe(409);

    const missing = await request(app)
      .post('/api/v1/platform/schools')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ name: 'Gamma' });
    expect(missing.status).toBe(400);
  });

  it('suspending a school blocks its logins, existing sessions and apply link; reactivating restores them', async () => {
    const { school, platformToken, adminToken } = await setup();
    const suspend = await request(app)
      .patch(`/api/v1/platform/schools/${school._id}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ isActive: false });
    expect(suspend.status).toBe(200);
    expect(suspend.body.isActive).toBe(false);

    expect((await login('admin@alpha.test', 'Password123!')).status).toBe(403);
    expect((await request(app).get('/api/v1/students').set('Authorization', `Bearer ${adminToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/public/schools/alpha')).status).toBe(404);

    await request(app)
      .patch(`/api/v1/platform/schools/${school._id}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ isActive: true });
    expect((await login('admin@alpha.test', 'Password123!')).status).toBe(200);
    expect((await request(app).get('/api/v1/students').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
  });

  it('teachers only see students in classes they teach', async () => {
    const { teacherToken, adminToken, myStudent, otherStudent } = await setup();
    const list = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${teacherToken}`);
    expect(list.body.map((s: { name: string }) => s.name)).toEqual(['Mine Kid']);

    const own = await request(app).get(`/api/v1/students/${myStudent._id}`).set('Authorization', `Bearer ${teacherToken}`);
    expect(own.status).toBe(200);
    const other = await request(app).get(`/api/v1/students/${otherStudent._id}`).set('Authorization', `Bearer ${teacherToken}`);
    expect(other.status).toBe(404);

    const adminList = await request(app).get('/api/v1/students').set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.body).toHaveLength(2);
  });
});
