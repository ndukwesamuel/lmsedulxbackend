import { Router } from 'express';
import { Types } from 'mongoose';
import { School } from '../models/School';
import { User } from '../models/User';
import { Student } from '../models/Student';
import { authenticatePlatform, PlatformRequest } from '../middleware/authenticate';
import { hashPassword } from '../utils/auth';
import { slugify } from '../services/slug';

const router = Router();

// Eduxl super-admin surface. Only platform tokens get past this (school
// admins, teachers and parents are rejected), and it is the one place that
// deliberately reads across tenants — via aggregate, which the tenant-scoping
// plugin doesn't hook, and only ever to return per-school counts, never any
// school's records.
router.use(authenticatePlatform);

async function schoolStats(schoolIds: Types.ObjectId[]) {
  const [students, users] = await Promise.all([
    Student.aggregate([
      { $match: { schoolId: { $in: schoolIds }, isActive: true } },
      { $group: { _id: '$schoolId', n: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { schoolId: { $in: schoolIds }, isActive: { $ne: false } } },
      { $group: { _id: { schoolId: '$schoolId', role: '$role' }, n: { $sum: 1 } } },
    ]),
  ]);

  const stats = new Map<string, { students: number; admins: number; teachers: number; parents: number }>();
  for (const id of schoolIds) stats.set(id.toString(), { students: 0, admins: 0, teachers: 0, parents: 0 });
  for (const s of students) stats.get(s._id.toString())!.students = s.n;
  for (const u of users) {
    const entry = stats.get(u._id.schoolId.toString())!;
    if (u._id.role === 'admin') entry.admins = u.n;
    if (u._id.role === 'teacher') entry.teachers = u.n;
    if (u._id.role === 'parent') entry.parents = u.n;
  }
  return stats;
}

function present(school: InstanceType<typeof School>, stats: Awaited<ReturnType<typeof schoolStats>>) {
  return {
    _id: school._id,
    name: school.name,
    address: school.address,
    plan: school.plan,
    code: school.code,
    slug: school.slug,
    isActive: school.isActive !== false,
    createdAt: school.createdAt,
    ...stats.get(school._id.toString()),
  };
}

router.get('/schools', async (_req: PlatformRequest, res) => {
  const schools = await School.find().sort({ createdAt: -1 });
  const stats = await schoolStats(schools.map((s) => s._id));
  res.json(schools.map((s) => present(s, stats)));
});

// Onboards a school: creates the school and its first admin login together.
router.post('/schools', async (req: PlatformRequest, res) => {
  const { name, code, slug, address, plan, adminName, adminEmail, adminPassword } = req.body ?? {};

  if (!name || !code || !adminName || !adminEmail || !adminPassword) {
    res.status(400).json({ error: 'name, code, adminName, adminEmail, and adminPassword are required' });
    return;
  }
  if (String(adminPassword).length < 8) {
    res.status(400).json({ error: 'adminPassword must be at least 8 characters' });
    return;
  }

  const finalSlug = slugify(slug || name);
  if (!finalSlug) {
    res.status(400).json({ error: 'Could not build a valid apply-link slug from that name' });
    return;
  }
  if (await School.exists({ slug: finalSlug })) {
    res.status(409).json({ error: `The apply link "${finalSlug}" is already used by another school` });
    return;
  }

  const school = await School.create({
    name: String(name).trim(),
    code: String(code).trim().toUpperCase(),
    slug: finalSlug,
    address: address || undefined,
    plan: plan || 'pilot',
  });

  try {
    await User.create({
      schoolId: school._id,
      role: 'admin',
      name: String(adminName).trim(),
      email: String(adminEmail).toLowerCase(),
      passwordHash: await hashPassword(adminPassword),
    });
  } catch (err) {
    // Don't leave a school behind with no way to log in to it.
    await School.deleteOne({ _id: school._id });
    throw err;
  }

  const stats = await schoolStats([school._id]);
  res.status(201).json(present(school, stats));
});

// Suspend/reactivate a school, or correct its details.
router.patch('/schools/:id', async (req: PlatformRequest, res) => {
  if (!Types.ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  const { name, address, plan, isActive } = req.body ?? {};
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    res.status(400).json({ error: 'isActive must be true or false' });
    return;
  }

  const update: Record<string, unknown> = {};
  if (name) update.name = String(name).trim();
  if (address !== undefined) update.address = address;
  if (plan) update.plan = plan;
  if (isActive !== undefined) update.isActive = isActive;

  const school = await School.findByIdAndUpdate(req.params.id, { $set: update }, { new: true });
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  const stats = await schoolStats([school._id]);
  res.json(present(school, stats));
});

export default router;
