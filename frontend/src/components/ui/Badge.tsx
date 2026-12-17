import dotIn from '../../assets/icons/dot-in.svg'
import dotOut from '../../assets/icons/dot-out.svg'
import dotAdjust from '../../assets/icons/dot-adjust.svg'
import Icon, { type IconTone } from './Icon'
import type { EntryType } from '../../api/types'
import './Badge.css'

const KINDS: Record<EntryType, { className: string; dot: string; tone: IconTone; text?: string }> = {
  IN: { className: 'badge-in', dot: dotIn, tone: 'in' },
  OUT: { className: 'badge-out', dot: dotOut, tone: 'out', text: 'RELEASED' },
  ADJUST: { className: 'badge-adjust', dot: dotAdjust, tone: 'adjust', text: 'COUNT' },
}

// Ledger entry type. IN adds stock, OUT is a release, ADJUST (shown as COUNT) sets the balance to a physical count.
export default function Badge({ kind }: { kind: EntryType }) {
  const label = KINDS[kind] ? kind : 'IN'
  const { className, dot, tone, text = label } = KINDS[label]
  return (
    <span className={`badge ${className}`}>
      <Icon src={dot} tone={tone} size={6} />
      {text}
    </span>
  )
}
