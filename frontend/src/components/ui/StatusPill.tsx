import type { ReleaseStatus } from '../../api/types'
import { STATUS_LABELS } from '../../utils/releases'

export default function StatusPill({ status }: { status: ReleaseStatus }) {
  return <span className={`status-pill status-${status}`}>{STATUS_LABELS[status] ?? status}</span>
}
