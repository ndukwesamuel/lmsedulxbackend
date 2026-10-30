import { Router } from 'express';
import { Subject, subjectNameKey } from '../models/Subject';
import { Grade } from '../models/Grade';
import { Class } from '../models/Class';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
  const subjects = await Subject.find({ schoolId: req.auth!.schoolId }).sort({ name: 1 });
  res.json(subjects);
});

router.post('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : undefined;

  if (!name) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  if (await Subject.findOne({ schoolId, nameKey: subjectNameKey(name) })) {
    res.status(409).json({ error: `${name} already exists` });
    return;
  }

  const subject = await Subject.create({ schoolId, name, nameKey: subjectNameKey(name), code: code || undefined });
  res.status(201).json(subject);
});

// Rename, change code, or (de)activate. A rename is copied onto existing
// grades so old result cards show the new name.
router.patch('/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const schoolId = req.auth!.schoolId;
  const subject = await Subject.findOne({ _id: req.params.id, schoolId });
  if (!subject) {
    res.status(404).json({ error: 'Subject not found' });
    return;
  }

  const { name, code, isActive } = req.body ?? {};
  if (name !== undefined) {
    const cleaned = String(name).trim().replace(/\s+/g, ' ');
    if (!cleaned) {
      res.status(400).json({ error: 'name cannot be empty' });
      return;
    }
    const clash = await Subject.findOne({ schoolId, nameKey: subjectNameKey(cleaned), _id: { $ne: subject._id } });
    if (clash) {
      res.status(409).json({ error: `${cleaned} already exists` });
      return;
    }
    subject.name = cleaned;
    subject.nameKey = subjectNameKey(cleaned);
  }
  if (code !== undefined) subject.code = String(code).trim() || undefined;
  if (isActive !== undefined) subject.isActive = Boolean(isActive);

  await subject.save();
  if (name !== undefined) await Grade.updateMany({ schoolId, subjectId: subject._id }, { $set: { subject: subject.name } });
  // A deactivated subject comes off every class; its old grades stay.
  if (subject.isActive === false) {
    await Class.updateMany({ schoolId }, { $pull: { subjects: { subjectId: subject._id } } });
  }

  res.json(subject);
});

export default router;
