import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { Admission } from '../models/Admission';
import { hashPassword } from '../utils/auth';

const app = createApp();

describe('Public apply link', () => {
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
    const school = await School.create({ name: 'Public Test School', plan: 'pilot', slug: 'public-test-school' });
    const passwordHash = await hashPassword('Password123!');
    const admin = await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'a@pub.school', passwordHash });
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'a@pub.school', password: 'Password123!' });
    return { school, admin, adminToken: login.body.token as string };
  }

  it('returns the school name for a valid slug, 404 for an unknown one', async () => {
    await setup();
    const ok = await request(app).get('/api/v1/public/schools/public-test-school');
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe('Public Test School');

    const missing = await request(app).get('/api/v1/public/schools/does-not-exist');
    expect(missing.status).toBe(404);
  });

  it('creates an Applied admission with source=public, no auth required', async () => {
    const { school } = await setup();

    const res = await request(app).post('/api/v1/public/schools/public-test-school/admissions').send({
      applicantName: 'New Kid',
      guardianName: 'Parent Guardian',
      guardianPhone: '0800000000',
      dob: '2016-01-01',
      gender: 'Male',
      residentialAddress: '1 Public Rd',
    });
    expect(res.status).toBe(201);

    const admission = await Admission.findOne({ schoolId: school._id, applicantName: 'New Kid' });
    expect(admission).toBeTruthy();
    expect(admission!.status).toBe('Applied');
    expect(admission!.source).toBe('public');
    expect(admission!.registration?.residentialAddress).toBe('1 Public Rd');
    expect(admission!.statusHistory[0].changedBy).toBeUndefined();
  });

  it('shows up in the admin admissions list', async () => {
    const { adminToken } = await setup();
    await request(app)
      .post('/api/v1/public/schools/public-test-school/admissions')
      .send({ applicantName: 'Listed Kid' });

    const list = await request(app).get('/api/v1/admissions').set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.some((a: { applicantName: string; source: string }) => a.applicantName === 'Listed Kid' && a.source === 'public')).toBe(true);
  });

  it('rejects a submission with no applicant name', async () => {
    await setup();
    const res = await request(app).post('/api/v1/public/schools/public-test-school/admissions').send({});
    expect(res.status).toBe(400);
  });

  it('silently accepts (but drops) a honeypot-filled submission', async () => {
    const { school } = await setup();
    const res = await request(app)
      .post('/api/v1/public/schools/public-test-school/admissions')
      .send({ applicantName: 'Bot Kid', website: 'http://spam.example' });
    expect(res.status).toBe(201);

    const admission = await Admission.findOne({ schoolId: school._id, applicantName: 'Bot Kid' });
    expect(admission).toBeNull();
  });

  it('404s for an unknown school slug', async () => {
    const res = await request(app)
      .post('/api/v1/public/schools/no-such-school/admissions')
      .send({ applicantName: 'X' });
    expect(res.status).toBe(404);
  });

  it("lets an admin fetch their own school's name/slug/code", async () => {
    const { adminToken } = await setup();
    const res = await request(app).get('/api/v1/school').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('public-test-school');
    expect(res.body.name).toBe('Public Test School');
  });
});
