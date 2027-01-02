import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The formatters take the time zone when the module loads, so load it in Manila's.
beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Manila')
  vi.resetModules()
})
afterEach(() => vi.unstubAllEnvs())

it('shows the local day for a moment, and the stored day for a calendar day', async () => {
  const { formatDate, formatMomentDate } = await import('./format')
  // 7:30 AM on January 2 in Manila.
  expect(formatMomentDate('2027-01-01T23:30:00.000Z')).toBe('01/02/2027')
  expect(formatDate('2027-01-02T00:00:00.000Z')).toBe('01/02/2027')
  expect(formatMomentDate(null)).toBe('—')
})
