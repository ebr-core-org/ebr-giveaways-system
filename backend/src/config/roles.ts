// The two kinds of account. Keep in step with frontend/src/utils/roles.ts.
//   admin:   the manager. Manages users, approves or rejects release requests, can release
//            directly (recorded as self-approved), rolls back entries, sees the Activity log.
//   encoder: adds and edits items, receives stock, counts stock, files release requests.
export const ROLES = ['admin', 'encoder'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Manager (admin)',
  encoder: 'Encoder',
};

export const isRole = (value: unknown): value is Role => (ROLES as readonly unknown[]).includes(value);
