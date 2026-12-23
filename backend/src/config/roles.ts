// The two kinds of account. Keep in step with frontend/src/utils/roles.ts.
//   admin:   looks after the system. Manages users, imports workbooks, sees the Activity log, and
//            can change any user's stock to help. Keeps no stock of their own.
//   encoder: a user with their own stock: adds items, receives, counts and releases, and undoes
//            their own mistakes. Can view everyone else's stock, not change it. (Managers approve releases in person, outside the system.)
export const ROLES = ['admin', 'encoder'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  encoder: 'Encoder',
};

export const isRole = (value: unknown): value is Role => (ROLES as readonly unknown[]).includes(value);
