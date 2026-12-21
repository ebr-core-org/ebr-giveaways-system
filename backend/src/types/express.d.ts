// The fields the auth middleware (middleware/auth.ts) adds to every signed-in request.
import type User from '../models/User';
import type { Section } from '../config/sections';

declare global {
  namespace Express {
    interface Request {
      // The signed-in user (requireAuth).
      user?: InstanceType<typeof User>;
      // Whose stock the request reads and writes (requireAuth): the user's own, or for the manager
      // the user they picked (X-Owner header).
      owner?: InstanceType<typeof User>;
      // Which of the owner's sections (X-Section header).
      section?: Section;
    }
  }
}

export {};
