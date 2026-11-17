import { Router } from 'express';
import { School } from '../models/School';
import { Admission } from '../models/Admission';
import { rateLimit } from '../middleware/rateLimit';
import { validateDocument } from '../services/registration';

const router = Router();

// No `authenticate` here on purpose — this is the one deliberately public
// surface in the API. A parent has no account; the schoolId is resolved
// from the :slug in the URL, never trusted from the request body.

router.get('/schools/:slug', async (req, res) => {
  // A suspended school's apply link behaves as if it doesn't exist.
  const school = await School.findOne({ slug: req.params.slug, isActive: { $ne: false } }).select(
    'name logo motto brandColor'
  );
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  // Branding only — the apply page shows the school's own logo and colour.
  res.json({ name: school.name, logo: school.logo ?? null, motto: school.motto ?? null, brandColor: school.brandColor ?? null });
});

// 10 submissions per hour per IP — generous for a real family, tight enough
// to blunt naive scripted abuse of an unauthenticated endpoint.
const applyLimiter = rateLimit(10, 60 * 60 * 1000);

router.post('/schools/:slug/admissions', applyLimiter, async (req, res) => {
  const school = await School.findOne({ slug: req.params.slug, isActive: { $ne: false } }).select('_id');
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }

  const body = req.body ?? {};

  // Honeypot: a real parent never fills this hidden field; a bot filling
  // every input on the page will. Report fake success so bots don't learn
  // to look for a different signal.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    res.status(201).json({ ok: true });
    return;
  }

  const { applicantName, guardianName, guardianPhone, guardianEmail } = body;
  if (!applicantName || typeof applicantName !== 'string' || !applicantName.trim()) {
    res.status(400).json({ error: "The child's name is required" });
    return;
  }

  const registrationFields = [
    'dob',
    'gender',
    'placeOfBirth',
    'nationality',
    'healthIssues',
    'residentialAddress',
    'father',
    'mother',
    'guardian',
    'passportPhoto',
    'birthCertificate',
  ] as const;

  if (body.passportPhoto) {
    const err = validateDocument(body.passportPhoto, 'Passport photograph', ['data:image/']);
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
  }
  if (body.birthCertificate) {
    const err = validateDocument(body.birthCertificate, 'Birth certificate', ['data:image/', 'data:application/pdf']);
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
  }

  const registration: Record<string, unknown> = {};
  for (const f of registrationFields) {
    if (body[f] !== undefined && body[f] !== '') registration[f] = body[f];
  }
  const hasRegistrationData = Object.keys(registration).length > 0;
  if (hasRegistrationData) registration.submittedAt = new Date();

  const admission = await Admission.create({
    schoolId: school._id,
    applicantName: applicantName.trim(),
    status: 'Applied',
    statusHistory: [{ status: 'Applied', changedAt: new Date() }],
    guardianName: guardianName || undefined,
    guardianPhone: guardianPhone || undefined,
    guardianEmail: guardianEmail || undefined,
    registration: hasRegistrationData ? registration : undefined,
    source: 'public',
  });

  res.status(201).json({ ok: true, applicantName: admission.applicantName });
});

export default router;
