import { useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import Pagination from '../../components/ui/Pagination'
import StatusPill from '../../components/ui/StatusPill'
import { releases } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { useSection } from '../section/useSection'
import { formatDate, formatNumber } from '../../utils/format'
import ReleasePanel from './ReleasePanel'
import NewReleasePanel from './NewReleasePanel'

const TABS = [
  { value: 'released', label: 'Released', statuses: ['released'] },
  { value: 'voided', label: 'Voided', statuses: ['voided'] },
  { value: 'all', label: 'All', statuses: [] },
]

// What went out, and to whom. ?open=<id> shows one; ?new=1 (or an item ID) opens the form
// (never in stock that is view only).
export default function ReleasesPage() {
  const { canEdit } = useSection()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.value === params.get('tab')) ?? TABS[0]
  const search = params.get('search') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const page = Number(params.get('page')) || 1
  const openId = params.get('open')
  const newFor = canEdit ? params.get('new') : null
  const searchTimer = useRef<number | undefined>(undefined)

  const list = useQuery(() => releases.list({ status: tab.statuses, search, from, to, page }), [tab.value, search, from, to, page])

  function set(changes: Record<string, string | null>, { keepPage = false } = {}) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!keepPage && !('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }
  const closePanel = () => set({ open: null, new: null }, { keepPage: true })

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Releases</h1>
            <p>What went out, who received it, and why.</p>
          </div>
          {canEdit && (
            <div className="page-actions">
              <Button onClick={() => set({ new: '1', open: null }, { keepPage: true })}>New release</Button>
            </div>
          )}
        </header>

        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.value} type="button" role="tab" className="tab" aria-selected={t.value === tab.value} onClick={() => set({ tab: t.value === TABS[0].value ? null : t.value })}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="toolbar">
          <TextField
            className="toolbar-search"
            label="Search"
            placeholder="Release no., recipient, DR/OR no., requested or approved by"
            defaultValue={search}
            onChange={(e) => {
              const value = e.target.value
              window.clearTimeout(searchTimer.current)
              searchTimer.current = window.setTimeout(() => set({ search: value.trim() || null }), 300)
            }}
          />
          <TextField label="From" type="date" value={from} onChange={(e) => set({ from: e.target.value })} />
          <TextField label="To" type="date" value={to} onChange={(e) => set({ to: e.target.value })} />
        </div>

        {list.error && <p className="alert">{list.error}</p>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Release no.</th>
                <th>Date</th>
                <th>Recipient</th>
                <th>Items</th>
                <th className="num">Pcs</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Approved by</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.releases.map((r) => (
                <tr key={r._id} className={`is-clickable ${r._id === openId ? 'is-selected' : ''}`} onClick={() => set({ open: r._id, new: null }, { keepPage: true })}>
                  <td>
                    <button type="button" className="link-button" onClick={() => set({ open: r._id, new: null }, { keepPage: true })}>
                      {r.releaseNo}
                    </button>
                  </td>
                  <td>{formatDate(r.date)}</td>
                  <td>
                    {r.recipient}
                    {r.refNo && <div className="small muted">{r.refNo}</div>}
                  </td>
                  <td className="small">{r.lines.map((l) => l.item?.name).join(', ')}</td>
                  <td className="num">{formatNumber(r.lines.reduce((sum, l) => sum + l.quantity, 0))}</td>
                  <td>{r.reason}</td>
                  <td>
                    <StatusPill status={r.status} />
                  </td>
                  <td className="muted">{r.approvedBy || '—'}</td>
                </tr>
              ))}
              {list.data && list.data.releases.length === 0 && (
                <tr>
                  <td colSpan={8} className="empty">
                    No releases match.
                  </td>
                </tr>
              )}
              {!list.data && list.isLoading && (
                <tr>
                  <td colSpan={8} className="empty">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {list.data && <Pagination page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={(p) => set({ page: String(p) }, { keepPage: true })} />}
      </div>

      {openId && <ReleasePanel key={openId} id={openId} onClose={closePanel} onChanged={list.reload} />}
      {newFor && (
        <NewReleasePanel
          itemId={newFor === '1' ? undefined : newFor}
          onClose={closePanel}
          onSaved={(release) => {
            list.reload()
            set({ new: null, open: release._id, tab: null }, { keepPage: true })
          }}
        />
      )}
    </div>
  )
}
