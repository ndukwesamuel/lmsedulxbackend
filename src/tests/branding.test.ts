import request from 'supertest';
import { createApp } from '../app';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { hashPassword } from '../utils/auth';

const app = createApp();

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function loginAs(schoolId: string, email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password, schoolId });
  return res.body.token as string;
}

describe('School profile, colour and wording', () => {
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
    const school = await School.create({ name: 'Brand School', plan: 'pilot', slug: 'brand-school' });
    const passwordHash = await hashPassword('Password123!');
    await User.create({ schoolId: school._id, role: 'admin', name: 'Admin', email: 'admin@b.school', passwordHash });
    await User.create({ schoolId: school._id, role: 'teacher', name: 'T', email: 't@b.school', passwordHash });
    const id = school._id.toString();
    return {
      adminToken: await loginAs(id, 'admin@b.school', 'Password123!'),
      teacherToken: await loginAs(id, 't@b.school', 'Password123!'),
    };
  }

  it('saves the school profile and shows it to every role and the apply page', async () => {
    const { adminToken, teacherToken } = await setup();

    const forbidden = await request(app).patch('/api/v1/school').set('Authorization', `Bearer ${teacherToken}`).send({ motto: 'x' });
    expect(forbidden.status).toBe(403);

    const saved = await request(app)
      .patch('/api/v1/school')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: ' Bright Stars Nursery & Primary School ',
        address: '4 Unity Close, Benin City',
        phone: '0803 000 0000',
        motto: 'Knowledge and Character',
        headTeacherName: 'Mrs A. Okoro',
        logo: PNG,
        stamp: PNG,
        brandColor: '#7A1F2B',
        wording: { pupil: 'Pupil', headTeacher: 'Proprietress', classTeacher: 'Class Teacher' },
      });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      name: 'Bright Stars Nursery & Primary School',
      motto: 'Knowledge and Character',
      brandColor: '#7a1f2b',
      logo: PNG,
      wording: { pupil: 'Pupil', headTeacher: 'Proprietress', classTeacher: 'Class Teacher' },
    });

    const teacherView = await request(app).get('/api/v1/school').set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherView.body.headTeacherName).toBe('Mrs A. Okoro');

    const pub = await request(app).get('/api/v1/public/schools/brand-school');
    expect(pub.body).toEqual({ name: 'Bright Stars Nursery & Primary School', logo: PNG, motto: 'Knowledge and Character', brandColor: '#7a1f2b' });

    // Clearing an image removes it.
    const cleared = await request(app).patch('/api/v1/school').set('Authorization', `Bearer ${adminToken}`).send({ stamp: null });
    expect(cleared.body.stamp).toBeUndefined();
  });

  it('rejects bad values', async () => {
    const { adminToken } = await setup();
    const patch = (body: object) => request(app).patch('/api/v1/school').set('Authorization', `Bearer ${adminToken}`).send(body);

    expect((await patch({ brandColor: 'red' })).status).toBe(400);
    expect((await patch({ wording: { pupil: 'Kid' } })).status).toBe(400);
    expect((await patch({ logo: 'data:application/pdf;base64,AAAA' })).status).toBe(400);
    expect((await patch({ logo: `data:image/png;base64,${'A'.repeat(600_000)}` })).status).toBe(400);
    expect((await patch({ name: '   ' })).status).toBe(400);
  });

  it('defaults to the wording the app used before', async () => {
    const { adminToken } = await setup();
    const res = await request(app).get('/api/v1/school').set('Authorization', `Bearer ${adminToken}`);
    expect(res.body.wording).toEqual({ pupil: 'Student', headTeacher: 'Head Teacher', classTeacher: 'Form Teacher' });
  });
});
