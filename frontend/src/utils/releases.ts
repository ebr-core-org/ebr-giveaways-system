import type { ReleaseStatus } from '../api/types'

// Keep in step with backend/src/models/Release.ts.
export const REASONS = ['Customer promo', 'Employee', 'Event', 'Management request', 'Other']

export const STATUS_LABELS: Record<ReleaseStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Released',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  voided: 'Voided',
}
