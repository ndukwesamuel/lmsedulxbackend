import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function makeSchoolWithAdmin(schoolName: string, adminEmail: string) {
  const school = await School.create({ name: schoolName, plan: 'pilot', slug: `${schoolName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2)}` });
  const passwordHash = await hashPassword('Password123!');
  const admin = await User.create({
    schoolId: school._id,
    role: 'admin',
    name: 'Admin',
    email: adminEmail,
    passwordHash,
  });
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: adminEmail, password: 'Password123!', schoolId: school._id.toString() });
  return { school, admin, token: login.body.token as string };
}

describe('SMIS API', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  afterEach(async () => {
    await clearTestDb();
  });

  it('logs in and creates a student directly', async () => {
    const { token, school } = await makeSchoolWithAdmin('Test School', 'admin@test.school');

    const teacher = await User.create({
      schoolId: school._id,
      role: 'teacher',
      name: 'Teacher One',
      email: 'teacher1@test.school',
      passwordHash: await hashPassword('pw'),
    });
    const klass = await Class.create({
      schoolId: school._id,
      name: 'JSS1',
      term: '2026 T1',
      formTeacherId: teacher._id,
    });

    const res = await request(app)
      .post('/api/v1/students')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Jane Doe', dob: '2014-01-01', classId: klass._id.toString() });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Jane Doe');
  });

  it('logs in with email + password only, no schoolId required', async () => {
    await makeSchoolWithAdmin('No SchoolId School', 'noid@test.school');

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'noid@test.school', password: 'Password123!' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.email).toBe('noid@test.school');
  });

  it('resolves the right account by password when the same email exists in two schools', async () => {
    const schoolA = await School.create({ name: 'Collision A', plan: 'pilot', slug: `collision-a-${Date.now()}` });
    const schoolB = await School.create({ name: 'Collision B', plan: 'pilot', slug: `collision-b-${Date.now()}` });
    await User.create({
      schoolId: schoolA._id,
      role: 'admin',
      name: 'Admin A',
      email: 'shared@dup.school',
      passwordHash: await hashPassword('PasswordA1!'),
    });
    await User.create({
      schoolId: schoolB._id,
      role: 'admin',
      name: 'Admin B',
      email: 'shared@dup.school',
      passwordHash: await hashPassword('PasswordB1!'),
    });

    const resA = await request(app).post('/api/v1/auth/login').send({ email: 'shared@dup.school', password: 'PasswordA1!' });
    expect(resA.status).toBe(200);
    expect(resA.body.user.schoolId).toBe(schoolA._id.toString());

    const resB = await request(app).post('/api/v1/auth/login').send({ email: 'shared@dup.school', password: 'PasswordB1!' });
    expect(resB.status).toBe(200);
    expect(resB.body.user.schoolId).toBe(schoolB._id.toString());
  });

  it('rejects login with a wrong password and no email', async () => {
    const noEmail = await request(app).post('/api/v1/auth/login').send({ password: 'x' });
    expect(noEmail.status).toBe(400);

    await makeSchoolWithAdmin('Wrong Pw School', 'wrongpw@test.school');
    const wrongPw = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'wrongpw@test.school', password: 'nope' });
    expect(wrongPw.status).toBe(401);
  });

  it('walks an admission through the full path to Active and creates a Student', async () => {
    const { token } = await makeSchoolWithAdmin('Path School', 'admin@path.school');
    const school = await School.findOne({ name: 'Path School' });
    const teacher = await User.create({
      schoolId: school!._id,
      role: 'teacher',
      name: 'Form Teacher',
      email: 'form@path.school',
      passwordHash: await hashPassword('pw'),
    });
    const klass = await Class.create({
      schoolId: school!._id,
      name: 'JSS1',
      term: '2026 T1',
      formTeacherId: teacher._id,
    });

    const createRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${token}`)
      .send({ applicantName: 'Applicant X' });
    expect(createRes.status).toBe(201);
    const admissionId = createRes.body._id;

    for (const newStatus of ['Reviewed', 'Interview', 'Approved']) {
      const stepRes = await request(app)
        .patch(`/api/v1/admissions/${admissionId}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ newStatus });
      expect(stepRes.status).toBe(200);
      expect(stepRes.body.status).toBe(newStatus);
    }

    // Registered now requires a completed registration form + documents.
    const PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await request(app)
      .patch(`/api/v1/admissions/${admissionId}/registration`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        dob: '2014-05-05',
        gender: 'Male',
        residentialAddress: '1 Test Road',
        guardian: { name: 'Guardian X', phone: '0800' },
        passportPhoto: PNG,
        birthCertificate: PNG,
      });

    const registeredRes = await request(app)
      .patch(`/api/v1/admissions/${admissionId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ newStatus: 'Registered' });
    expect(registeredRes.status).toBe(200);
    expect(registeredRes.body.status).toBe('Registered');
    expect(registeredRes.body.registration.registrationNumber).toMatch(/\/\d{4}\/0001$/);

    const activeRes = await request(app)
      .patch(`/api/v1/admissions/${admissionId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ newStatus: 'Active', classId: klass._id.toString(), dob: '2014-05-05' });
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.status).toBe('Active');

    const studentsRes = await request(app)
      .get('/api/v1/students')
      .set('Authorization', `Bearer ${token}`);
    expect(studentsRes.body.some((s: { admissionId: string }) => s.admissionId === admissionId)).toBe(true);
  });

  it('rejects an invalid transition (Applied -> Active) with 400', async () => {
    const { token } = await makeSchoolWithAdmin('Invalid School', 'admin@invalid.school');
    const createRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${token}`)
      .send({ applicantName: 'Applicant Y' });

    const res = await request(app)
      .patch(`/api/v1/admissions/${createRes.body._id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ newStatus: 'Active' });

    expect(res.status).toBe(400);
  });

  it('lets a form teacher mark attendance for their whole class in one call', async () => {
    const { token: adminToken } = await makeSchoolWithAdmin('Attendance School', 'admin@att.school');
    const school = await School.findOne({ name: 'Attendance School' });
    const teacherPasswordHash = await hashPassword('TeachPw123!');
    const teacher = await User.create({
      schoolId: school!._id,
      role: 'teacher',
      name: 'Attendance Teacher',
      email: 'teacher@att.school',
      passwordHash: teacherPasswordHash,
    });
    const klass = await Class.create({
      schoolId: school!._id,
      name: 'JSS1',
      term: '2026 T1',
      formTeacherId: teacher._id,
    });

    const s1 = await request(app)
      .post('/api/v1/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'S1', dob: '2014-01-01', classId: klass._id.toString() });
    const s2 = await request(app)
      .post('/api/v1/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'S2', dob: '2014-01-02', classId: klass._id.toString() });

    const teacherLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'teacher@att.school', password: 'TeachPw123!', schoolId: school!._id.toString() });
    const teacherToken = teacherLogin.body.token;

    const markRes = await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        classId: klass._id.toString(),
        date: '2026-02-02',
        entries: [
          { studentId: s1.body._id, present: true },
          { studentId: s2.body._id, present: false },
        ],
      });

    expect(markRes.status).toBe(200);
    expect(markRes.body).toHaveLength(2);

    const summaryRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.totalActiveStudents).toBe(2);
  });

  it('never leaks another school\'s data across the API', async () => {
    const schoolAAuth = await makeSchoolWithAdmin('Alpha School', 'admin@alpha.school');
    const schoolBAuth = await makeSchoolWithAdmin('Beta School', 'admin@beta.school');

    const teacherB = await User.create({
      schoolId: schoolBAuth.school._id,
      role: 'teacher',
      name: 'Teacher B',
      email: 'teacher@beta.school',
      passwordHash: await hashPassword('pw'),
    });
    const classB = await Class.create({
      schoolId: schoolBAuth.school._id,
      name: 'B Class',
      term: '2026 T1',
      formTeacherId: teacherB._id,
    });
    const studentB = await request(app)
      .post('/api/v1/students')
      .set('Authorization', `Bearer ${schoolBAuth.token}`)
      .send({ name: 'Beta Student', dob: '2014-01-01', classId: classB._id.toString() });

    // School A's admin tries to fetch School B's student directly by id.
    const crossRes = await request(app)
      .get(`/api/v1/students/${studentB.body._id}`)
      .set('Authorization', `Bearer ${schoolAAuth.token}`);
    expect(crossRes.status).toBe(404);

    // School A's admin lists students: must not include School B's student.
    const listRes = await request(app)
      .get('/api/v1/students')
      .set('Authorization', `Bearer ${schoolAAuth.token}`);
    expect(listRes.body.some((s: { _id: string }) => s._id === studentB.body._id)).toBe(false);
  });
});
