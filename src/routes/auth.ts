import { Router } from 'express';
import { User } from '../models/User';
import { comparePassword, signToken } from '../utils/auth';

const router = Router();

router.post('/login', async (req, res) => {
  const { email, password, schoolId } = req.body ?? {};

  if (!email || !password || !schoolId) {
    res.status(400).json({ error: 'email, password, and schoolId are required' });
    return;
  }

  // schoolId from the client is trusted ONLY here, at login, to locate the
  // account — never afterwards. Every subsequent request is scoped by the
  // schoolId embedded in the issued JWT, not by anything the client sends.
  const user = await User.findOne({ schoolId, email: String(email).toLowerCase() }).select('+passwordHash');
  if (!user) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const valid = await comparePassword(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const token = signToken({
    userId: user._id.toString(),
    schoolId: user.schoolId.toString(),
    role: user.role,
  });

  res.json({
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
    },
  });
});

export default router;
