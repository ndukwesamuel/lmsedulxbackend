import { connectDB, disconnectDB } from '../config/db';
import { PlatformAdmin } from '../models/PlatformAdmin';
import { hashPassword } from '../utils/auth';

// Creates an Eduxl platform (super admin) account, or resets the password of
// an existing one. There is deliberately no API or sign-up page for this.
//
//   npm run create-superadmin -- --email ops@eduxl.com --name "Eduxl Ops" --password 'S3cure-pass'
//
// The password can come from SUPERADMIN_PASSWORD instead of --password, to
// keep it out of shell history.

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.toLowerCase().trim();
  const name = arg('name') ?? 'Eduxl Admin';
  const password = arg('password') ?? process.env.SUPERADMIN_PASSWORD;

  if (!email || !password) {
    console.error('Usage: npm run create-superadmin -- --email <email> [--name <name>] --password <password>');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  await connectDB();
  const passwordHash = await hashPassword(password);
  const existing = await PlatformAdmin.findOne({ email });
  if (existing) {
    existing.set({ name, passwordHash, isActive: true });
    await existing.save();
    console.log(`Updated super admin ${email} (password reset).`);
  } else {
    await PlatformAdmin.create({ email, name, passwordHash });
    console.log(`Created super admin ${email}.`);
  }
}

main()
  .then(() => disconnectDB())
  .catch((err) => {
    console.error('Failed:', err.message);
    return disconnectDB().finally(() => process.exit(1));
  });
