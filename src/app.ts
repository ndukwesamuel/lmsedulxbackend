import 'express-async-errors';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import studentRoutes from './routes/students';
import classRoutes from './routes/classes';
import admissionRoutes from './routes/admissions';
import attendanceRoutes from './routes/attendance';
import dashboardRoutes from './routes/dashboard';
import gradeRoutes from './routes/grades';
import notificationRoutes from './routes/notifications';
import feeRoutes from './routes/fees';
import expenseRoutes from './routes/expenses';
import announcementRoutes from './routes/announcements';
import reportCardRoutes from './routes/reportCards';
import resultReleaseRoutes from './routes/resultReleases';
import schoolRoutes from './routes/school';
import publicRoutes from './routes/public';

export function createApp() {
  const app = express();

  // Railway sits in front of the app behind a proxy; trust its
  // X-Forwarded-For so req.ip reflects the real client (used by the public
  // apply-form rate limiter), not Railway's edge.
  app.set('trust proxy', 1);

  app.use(cors());
  // Registration documents (passport photo, birth certificate) are posted as
  // base64 data URIs, so the body can be a few MB.
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/v1/health', (_req, res) => res.json({ ok: true }));

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/students', studentRoutes);
  app.use('/api/v1/classes', classRoutes);
  app.use('/api/v1/admissions', admissionRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/grades', gradeRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/fees', feeRoutes);
  app.use('/api/v1/expenses', expenseRoutes);
  app.use('/api/v1/announcements', announcementRoutes);
  app.use('/api/v1/report-cards', reportCardRoutes);
  app.use('/api/v1/result-releases', resultReleaseRoutes);
  app.use('/api/v1/school', schoolRoutes);
  app.use('/api/v1/public', publicRoutes);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err.message);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
