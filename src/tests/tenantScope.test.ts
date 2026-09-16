import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { School } from '../models/School';
import { User } from '../models/User';
import { hashPassword } from '../utils/auth';

describe('tenant-scoping plugin', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  afterEach(async () => {
    await clearTestDb();
  });

  it('rejects a find() with no schoolId filter', async () => {
    await expect(User.find({})).rejects.toThrow(/Tenant scope violation/);
  });

  it('rejects a findOne() with no schoolId filter', async () => {
    await expect(User.findOne({ email: 'x@example.com' })).rejects.toThrow(/Tenant scope violation/);
  });

  it('rejects saving a document with no schoolId', async () => {
    const user = new User({
      role: 'admin',
      name: 'No School',
      email: 'noschool@example.com',
      passwordHash: 'hash',
    });
    // The schema-level `required: true` on schoolId (added by the plugin)
    // catches this before the plugin's own pre-save guard even runs.
    await expect(user.save()).rejects.toThrow(/schoolId/);
  });

  it('allows a query scoped by schoolId and only returns that school\'s data', async () => {
    const schoolA = await School.create({ name: 'School A', plan: 'pilot', slug: `school-a-${Date.now()}` });
    const schoolB = await School.create({ name: 'School B', plan: 'pilot', slug: `school-b-${Date.now()}` });

    const passwordHash = await hashPassword('pw');
    await User.create({ schoolId: schoolA._id, role: 'admin', name: 'Admin A', email: 'admin@a.test', passwordHash });
    await User.create({ schoolId: schoolB._id, role: 'admin', name: 'Admin B', email: 'admin@b.test', passwordHash });

    const usersInA = await User.find({ schoolId: schoolA._id });
    expect(usersInA).toHaveLength(1);
    expect(usersInA[0].name).toBe('Admin A');

    // A request for School B's user scoped under School A's id must not
    // return School B's record — the cross-tenant leak this plugin exists to prevent.
    const crossTenantLookup = await User.findOne({ schoolId: schoolA._id, email: 'admin@b.test' });
    expect(crossTenantLookup).toBeNull();
  });
});
