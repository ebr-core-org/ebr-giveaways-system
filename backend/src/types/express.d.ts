// The fields the auth middleware (middleware/auth.ts) adds to every signed-in request.
import type User from '../models/User';

declare global {
  namespace Express {
    interface Request {
      // The signed-in user (requireAuth).
      user?: InstanceType<typeof User>;
    }
  }
}

export {};
