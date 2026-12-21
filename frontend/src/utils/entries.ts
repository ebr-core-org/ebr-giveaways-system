import type { Entry } from '../api/types'
import { formatNumber } from './format'

// What an entry was: where stock came from, who a release went to, or a count.
export function entryDetails(entry: Entry) {
  if (entry.type === 'OUT' && entry.release) {
    const r = entry.release
    return [r.releaseNo, r.recipient, r.refNo, r.requestedBy && `req. by ${r.requestedBy}`].filter(Boolean).join(' · ')
  }
  if (entry.type === 'ADJUST') {
    const sign = (entry.adjustment ?? 0) > 0 ? '+' : ''
    return `Counted ${formatNumber(entry.countedQuantity)} (${sign}${formatNumber(entry.adjustment)})${entry.notes ? ` · ${entry.notes}` : ''}`
  }
  return [entry.source, entry.refNo, entry.notes].filter(Boolean).join(' · ')
}
