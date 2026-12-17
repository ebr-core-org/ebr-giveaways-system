import type { Role } from '../api/types'

// Keep in step with backend/src/config/roles.ts.
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Manager (admin)',
  encoder: 'Encoder',
}
