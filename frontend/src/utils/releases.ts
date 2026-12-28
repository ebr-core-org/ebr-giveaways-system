import type { ReleaseStatus, Section } from '../api/types'

// Keep in step with backend/src/models/Release.ts.
export const REASONS: Record<Section, string[]> = {
  giveaways: ['Customer promo', 'Employee', 'Event', 'Management request', 'Other'],
  office: ['Office use', 'New employee', 'Replacement', 'Event', 'Other'],
  batteries: ['Borrowed', 'Customer vehicle', 'Company vehicle', 'Replacement', 'Other'],
}

export const STATUS_LABELS: Record<ReleaseStatus, string> = {
  released: 'Released',
  voided: 'Voided',
}
