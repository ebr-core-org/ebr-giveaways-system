// Creates the first manager (admin) account from SEED_ADMIN_ID / SEED_ADMIN_PASSWORD / SEED_ADMIN_NAME
// in backend/.env. Run once per database:  npm run seed:admin
// Does nothing if that ID already exists.
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import User from '../src/models/User';

async function main() {
  const userId = String(process.env.SEED_ADMIN_ID ?? '').trim().toLowerCase();
  const password = String(process.env.SEED_ADMIN_PASSWORD ?? '');
  const name = String(process.env.SEED_ADMIN_NAME ?? 'Administrator').trim();
  if (!userId || password.length < 8 || password === 'change-me') {
    throw new Error('Set SEED_ADMIN_ID and SEED_ADMIN_PASSWORD (at least 8 characters, not "change-me") in backend/.env');
  }
  await connectDB();
  if (await User.exists({ userId })) {
    console.log(`User "${userId}" already exists in ${mongoDbName}; nothing to do.`);
    return;
  }
  const user = new User({ userId, name, role: 'admin' });
  await (user as unknown as { setPassword(p: string): Promise<void> }).setPassword(password);
  await user.save();
  console.log(`Created manager account "${userId}" in ${mongoDbName}.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
