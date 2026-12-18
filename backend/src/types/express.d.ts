// The fields the auth middleware (middleware/auth.ts) adds to every signed-in request.
import type User from '../models/User';
import type { Section } from '../config/sections';

declare global {
  namespace Express {
    interface Request {
      // The signed-in user (requireAuth).
      user?: InstanceType<typeof User>;
      // The section whose data the request reads and writes (requireAuth): the encoder's own, or
      // the one the manager picked (X-Section header).
      section?: Section;
    }
  }
}

export {};
