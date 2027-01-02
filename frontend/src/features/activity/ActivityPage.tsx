import { useSearchParams } from 'react-router-dom'
import TextField from '../../components/ui/TextField'
import { SelectField } from '../../components/ui/Fields'
import Pagination from '../../components/ui/Pagination'
import { audit } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { useSection } from '../section/useSection'
import { SECTIONS, sectionLabel } from '../../utils/sections'
import type { AuditEntry } from '../../api/types'

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.logout': 'Signed out',
  'user.create': 'Added user',
  'user.update': 'Changed user',
  'user.password_reset': 'Set new password',
  'user.unlock': 'Unlocked user',
  'item.create': 'Added item',
  'item.update': 'Edited item',
  'item.archive': 'Archived item',
  'item.restore': 'Restored item',
  'stock.receive': 'Received stock',
  'stock.count': 'Counted stock',
  'stock.rollback': 'Rolled back entry',
  'release.create': 'Released items',
  'release.update': 'Edited release',
  'release.void': 'Voided release',
  'report.export': 'Downloaded report',
  'import.workbook': 'Imported workbook',
  // From when releases needed approval.
  'release.approve': 'Approved release',
  'release.reject': 'Rejected release',
  'release.cancel': 'Cancelled release',
}

const timeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })

function summary(entry: AuditEntry) {
  const d = entry.details ?? {}
  if (entry.changes) return Object.entries(entry.changes).map(([field, c]) => `${field}: ${String(c.from ?? '') || '—'} → ${String(c.to ?? '') || '—'}`).join('; ')
  if (entry.action === 'auth.login_failed') return `Username "${d.userId}"`
  if (d.note) return String(d.note)
  if (d.quantity) return `${d.quantity} pcs${d.source ? ` from ${d.source}` : ''}`
  if (d.countedQuantity !== undefined) return `Counted ${d.countedQuantity}`
  if (d.report) return String(d.report)
  if (entry.action === 'import.workbook') return `${d.items} items, ${d.stockIns} stock-in entries, ${d.releases} releases`
  return ''
}

// Who did what, and when (admin only). Entries are kept for a year.
export default function ActivityPage() {
  const [params, setParams] = useSearchParams()
  const { owners } = useSection()
  const query = { type: params.get('type') ?? '', owner: params.get('owner') ?? '', section: params.get('section') ?? '', from: params.get('from') ?? '', to: params.get('to') ?? '', search: params.get('search') ?? '', page: Number(params.get('page')) || 1 }
  const list = useQuery(() => audit(query), [params.toString()])

  function set(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Activity</h1>
            <p>Who did what, and when. Kept for a year.</p>
          </div>
        </header>
        <div className="toolbar">
          <TextField className="toolbar-search" label="Search" placeholder="Item, release, or user" defaultValue={query.search} onBlur={(e) => set({ search: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && set({ search: e.currentTarget.value.trim() })} />
          <SelectField label="Type" placeholder="Everything" options={list.data?.types ?? []} value={query.type} onChange={(e) => set({ type: e.target.value })} />
          <SelectField label="Whose stock" placeholder="Everyone's" options={owners.map((o) => ({ value: o._id, label: o.name }))} value={query.owner} onChange={(e) => set({ owner: e.target.value })} />
          <SelectField label="Section" placeholder="All sections" options={SECTIONS} value={query.section} onChange={(e) => set({ section: e.target.value })} />
          <TextField label="From" type="date" value={query.from} onChange={(e) => set({ from: e.target.value })} />
          <TextField label="To" type="date" value={query.to} onChange={(e) => set({ to: e.target.value })} />
        </div>
        {list.error && <p className="alert">{list.error}</p>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
                <th>On</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.entries.map((e) => (
                <tr key={e._id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                    {timeFormat.format(new Date(e.at))}
                  </td>
                  <td>{e.actor?.name ?? '—'}</td>
                  <td>{ACTION_LABELS[e.action] ?? e.action}</td>
                  <td className="small">
                    {e.target?.label ?? ''}
                    {e.section && <div className="muted">{[sectionLabel(e.section), e.owner?.name].filter(Boolean).join(' · ')}</div>}
                  </td>
                  <td className="small muted">{summary(e)}</td>
                </tr>
              ))}
              {list.data && list.data.entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty">
                    No activity matches.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {list.data && <Pagination page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={(p) => set({ page: String(p) })} />}
      </div>
    </div>
  )
}
