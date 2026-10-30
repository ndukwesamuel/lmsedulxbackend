import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Subject } from '../models/Subject';
import { Admission } from '../models/Admission';
import { Grade } from '../models/Grade';
import { hashPassword } from '../utils/auth';

const app = createApp();

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Phase 4: registration form + results release gate', () => {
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
    const school = await School.create({ name: 'Reg School', plan: 'pilot', code: 'RGS', slug: `reg-school-${Date.now()}`, terms: ['2026 T1'], currentTerm: '2026 T1' });
    const passwordHash = await hashPassword('Password123!');
    const admin = await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'a@r.school', passwordHash });
    const teacher = await User.create({ schoolId: school._id, role: 'teacher', name: 'T', email: 't@r.school', passwordHash });
    const parent = await User.create({ schoolId: school._id, role: 'parent', name: 'P', email: 'p@r.school', passwordHash });
    const general = await Subject.create({ schoolId: school._id, name: 'General Studies', nameKey: 'general studies' });
    const klass = await Class.create({ schoolId: school._id, name: 'JSS1', formTeacherId: teacher._id, subjects: [{ subjectId: general._id }] });
    const adminToken = await loginAs(school._id.toString(), 'a@r.school', 'Password123!');
    const teacherToken = await loginAs(school._id.toString(), 't@r.school', 'Password123!');
    const parentToken = await loginAs(school._id.toString(), 'p@r.school', 'Password123!');
    return { school, admin, teacher, parent, klass, general, adminToken, teacherToken, parentToken };
  }

  async function createApprovedAdmission(adminToken: string) {
    const created = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantName: 'Jane Doe' });
    const id = created.body._id as string;
    for (const newStatus of ['Reviewed', 'Interview', 'Approved']) {
      await request(app)
        .patch(`/api/v1/admissions/${id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ newStatus });
    }
    return id;
  }

  it('blocks Approved -> Registered until the registration form is complete', async () => {
    const { adminToken } = await setup();
    const id = await createApprovedAdmission(adminToken);

    const blocked = await request(app)
      .patch(`/api/v1/admissions/${id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newStatus: 'Registered' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toMatch(/incomplete/i);
  });

  it('accepts the registration form and mints a SCHOOL/YEAR/SEQ number on Registered', async () => {
    const { adminToken } = await setup();
    const id = await createApprovedAdmission(adminToken);

    const reg = await request(app)
      .patch(`/api/v1/admissions/${id}/registration`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        dob: '2014-05-01',
        gender: 'Female',
        residentialAddress: '1 Test St',
        father: { name: 'John Doe', phone: '0803' },
        passportPhoto: PNG,
        birthCertificate: PNG,
      });
    expect(reg.status).toBe(200);

    const registered = await request(app)
      .patch(`/api/v1/admissions/${id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newStatus: 'Registered' });
    expect(registered.status).toBe(200);
    expect(registered.body.registration.registrationNumber).toMatch(
      new RegExp(`^RGS/${new Date().getFullYear()}/0001$`)
    );
  });

  it('rejects an oversized or wrong-type document', async () => {
    const { adminToken } = await setup();
    const id = await createApprovedAdmission(adminToken);
    const res = await request(app)
      .patch(`/api/v1/admissions/${id}/registration`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ passportPhoto: 'data:application/pdf;base64,AAAA' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passport/i);
  });

  it('hides grades and report card from a parent until the class+term is released', async () => {
    const { school, klass, general, parent, adminToken, teacherToken, parentToken } = await setup();
    const student = await Student.create({
      schoolId: school._id,
      name: 'Kid',
      dob: '2014-01-01',
      classId: klass._id,
      guardianUserId: parent._id,
      isActive: true,
    });
    await request(app)
      .post('/api/v1/grades')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ studentId: student._id.toString(), classId: klass._id.toString(), subjectId: general._id.toString(), term: '2026 T1', caScore: 30, examScore: 50 });

    // Before release
    const before = await request(app)
      .get(`/api/v1/report-cards/${student._id}?term=2026 T1`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(before.status).toBe(200);
    expect(before.body.released).toBe(false);
    expect(before.body.subjects).toHaveLength(0);

    const gradesBefore = await request(app)
      .get(`/api/v1/grades?studentId=${student._id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(gradesBefore.body).toHaveLength(0);

    // Release
    const rel = await request(app)
      .post('/api/v1/result-releases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: klass._id.toString(), term: '2026 T1' });
    expect(rel.status).toBe(201);

    // After release
    const after = await request(app)
      .get(`/api/v1/report-cards/${student._id}?term=2026 T1`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(after.body.released).toBe(true);
    expect(after.body.subjects).toHaveLength(1);

    const gradesAfter = await request(app)
      .get(`/api/v1/grades?studentId=${student._id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(gradesAfter.body).toHaveLength(1);
  });

  it('still shows staff the results regardless of release state', async () => {
    const { school, klass, general, teacherToken } = await setup();
    const student = await Student.create({
      schoolId: school._id, name: 'Kid2', dob: '2014-01-01', classId: klass._id, isActive: true,
    });
    await Grade.create({
      schoolId: school._id, studentId: student._id, classId: klass._id,
      subjectId: general._id, subject: 'General Studies', term: '2026 T1', caScore: 20, examScore: 40, enteredBy: student._id,
    });
    const res = await request(app)
      .get(`/api/v1/report-cards/${student._id}?term=2026 T1`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(res.body.released).toBe(false);
    expect(res.body.subjects).toHaveLength(1);
  });
});
