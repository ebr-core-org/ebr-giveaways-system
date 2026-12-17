import { Link, useSearchParams } from 'react-router-dom'
import Badge from '../../components/ui/Badge'
import TextField from '../../components/ui/TextField'
import { SelectField } from '../../components/ui/Fields'
import Pagination from '../../components/ui/Pagination'
import { stock } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { formatDate, formatNumber } from '../../utils/format'
import { entryDetails } from '../../utils/entries'
import type { ItemRef } from '../../api/types'

const TYPE_OPTIONS = [
  { value: 'IN', label: 'Received' },
  { value: 'OUT', label: 'Released' },
  { value: 'ADJUST', label: 'Counts' },
]

// Every stock entry across items, newest first: what came in, went out, or was counted.
export default function StockPage() {
  const [params, setParams] = useSearchParams()
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const type = params.get('type') ?? ''
  const page = Number(params.get('page')) || 1
  const list = useQuery(() => stock.list({ from, to, type, page }), [from, to, type, page])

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
            <h1>Stock entries</h1>
            <p>Everything received, released and counted, newest first.</p>
          </div>
        </header>
        <div className="toolbar">
          <TextField label="From" type="date" value={from} onChange={(e) => set({ from: e.target.value })} />
          <TextField label="To" type="date" value={to} onChange={(e) => set({ to: e.target.value })} />
          <SelectField label="Entry" placeholder="All entries" options={TYPE_OPTIONS} value={type} onChange={(e) => set({ type: e.target.value })} />
        </div>
        {list.error && <p className="alert">{list.error}</p>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Item</th>
                <th>Entry</th>
                <th className="num">Qty</th>
                <th className="num">Balance after</th>
                <th>Details</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.entries.map((entry) => {
                const item = entry.item as ItemRef
                return (
                  <tr key={entry._id}>
                    <td>{formatDate(entry.date)}</td>
                    <td>
                      <Link to={`/items?open=${item._id}`}>{item.name}</Link>
                      <div className="small muted">
                        {item.itemId} · Box {item.boxNo || '—'}
                      </div>
                    </td>
                    <td>
                      <Badge kind={entry.type} />
                    </td>
                    <td className="num">{entry.type === 'ADJUST' ? '' : formatNumber(entry.quantity)}</td>
                    <td className="num">{formatNumber(entry.endingBalance)}</td>
                    <td className="small">{entryDetails(entry)}</td>
                    <td className="muted">{entry.createdBy?.name}</td>
                  </tr>
                )
              })}
              {list.data && list.data.entries.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty">
                    No entries match.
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
