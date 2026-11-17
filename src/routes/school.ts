import { Router } from 'express';
import { School, WORDING_CHOICES } from '../models/School';
import { authenticate, AuthedRequest } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { validateGradingScale } from '../services/grading';

const router = Router();

router.use(authenticate);

const PUBLIC_FIELDS =
  'name slug code address terms currentTerm gradingScale logo phone motto headTeacherName signature stamp brandColor wording';

const MAX_IMAGE_BYTES = 400_000;
const PROFILE_TEXT = { name: 120, address: 200, phone: 40, motto: 120, headTeacherName: 80 } as const;

// '' or null clears an image; otherwise it must be a small image data URI.
function imageError(value: unknown, label: string): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !value.startsWith('data:image/')) return `${label} must be an image`;
  const b64 = value.slice(value.indexOf(',') + 1);
  if ((b64.length * 3) / 4 > MAX_IMAGE_BYTES) return `${label} is too large (max 400 KB)`;
  return null;
}

// The caller's own school — name/slug/code for the admin UI's public apply
// link, plus the terms and grading scale every role's screens use.
router.get('/', async (req: AuthedRequest, res) => {
  const school = await School.findById(req.auth!.schoolId).select(PUBLIC_FIELDS);
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }
  res.json(school);
});

// Admin settings: the list of terms, which one is current, and the grading scale.
router.patch('/', requireRole('admin'), async (req: AuthedRequest, res) => {
  const body = req.body ?? {};
  const { terms, currentTerm, gradingScale, brandColor, wording } = body;
  const school = await School.findById(req.auth!.schoolId);
  if (!school) {
    res.status(404).json({ error: 'School not found' });
    return;
  }

  if (terms !== undefined) {
    if (!Array.isArray(terms) || terms.some((t) => typeof t !== 'string' || !t.trim())) {
      res.status(400).json({ error: 'terms must be a list of term names' });
      return;
    }
    const cleaned = [...new Set(terms.map((t: string) => t.trim().replace(/\s+/g, ' ')))];
    if (cleaned.length === 0) {
      res.status(400).json({ error: 'The school needs at least one term' });
      return;
    }
    school.terms = cleaned;
  }

  if (currentTerm !== undefined) school.currentTerm = String(currentTerm).trim();
  if (!school.terms.includes(school.currentTerm)) {
    res.status(400).json({ error: 'currentTerm must be one of the school’s terms' });
    return;
  }

  if (gradingScale !== undefined) {
    const error = validateGradingScale(gradingScale);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    school.gradingScale = gradingScale
      .map((b: { minScore: number; grade: string; remark?: string }) => ({
        minScore: b.minScore,
        grade: b.grade.trim(),
        remark: (b.remark ?? '').trim(),
      }))
      .sort((a: { minScore: number }, b: { minScore: number }) => b.minScore - a.minScore);
  }

  // School profile.
  for (const [field, max] of Object.entries(PROFILE_TEXT) as [keyof typeof PROFILE_TEXT, number][]) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string' || body[field].length > max) {
      res.status(400).json({ error: `${field} must be text of up to ${max} characters` });
      return;
    }
    const value = body[field].trim();
    if (field === 'name' && !value) {
      res.status(400).json({ error: 'The school name cannot be empty' });
      return;
    }
    school.set(field, value || undefined);
  }
  for (const [field, label] of [
    ['logo', 'Logo'],
    ['signature', 'Signature'],
    ['stamp', 'Stamp'],
  ] as const) {
    if (body[field] === undefined) continue;
    const error = imageError(body[field], label);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    school.set(field, body[field] || undefined);
  }
  if (brandColor !== undefined) {
    if (brandColor !== null && brandColor !== '' && !/^#[0-9a-fA-F]{6}$/.test(brandColor)) {
      res.status(400).json({ error: 'brandColor must be a colour like #0d9488' });
      return;
    }
    school.brandColor = brandColor ? brandColor.toLowerCase() : undefined;
  }
  if (wording !== undefined) {
    for (const key of Object.keys(WORDING_CHOICES) as (keyof typeof WORDING_CHOICES)[]) {
      if (wording?.[key] === undefined) continue;
      if (!(WORDING_CHOICES[key] as readonly string[]).includes(wording[key])) {
        res.status(400).json({ error: `wording.${key} must be one of: ${WORDING_CHOICES[key].join(', ')}` });
        return;
      }
      school.set(`wording.${key}`, wording[key]);
    }
  }

  await school.save();
  res.json(await School.findById(school._id).select(PUBLIC_FIELDS));
});

export default router;
