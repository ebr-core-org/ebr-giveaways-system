import { useState } from 'react'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { reports, type ReportKind } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import { saveDownload } from '../../api/download'
import { formatDate, formatNumber, todayInputValue } from '../../utils/format'
import { useSection } from '../section/useSection'
import { sectionLabel } from '../../utils/sections'
import type { ItemRef } from '../../api/types'

interface SummaryRow {
  item: ItemRef
  balance: number
  lastEntryDate: string | null
}
interface MovementRow {
  item: ItemRef
  opening: number
  in: number
  out: number
  adjusted: number
  closing: number
}
interface ReleasedRow {
  releaseNo: string
  date: string
  recipient: string
  refNo: string
  requestedBy: string
  reason: string
  item: ItemRef
  quantity: number
  approvedBy: string
  selfApproved: boolean
}

const REPORTS: { kind: ReportKind; title: string; description: string; range: boolean }[] = [
  { kind: 'summary', title: 'Summary', description: "Every item's ending balance as of a day.", range: false },
  { kind: 'movement', title: 'Stock movement', description: 'Received, released and count changes per item for a period (one day for a daily report).', range: true },
  { kind: 'released', title: 'Released', description: 'Who got what, when and why, for a period.', range: true },
]

const monthStart = () => `${todayInputValue().slice(0, 8)}01`

export default function ReportsPage() {
  const { section } = useSection()
  const [kind, setKind] = useState<ReportKind>('summary')
  const [asOf, setAsOf] = useState(todayInputValue())
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(todayInputValue())
  const [rows, setRows] = useState<unknown[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'' | 'view' | 'download'>('')
  const report = REPORTS.find((r) => r.kind === kind)!
  const params: Record<string, string> = report.range ? { from, to } : { asOf }

  async function view() {
    setBusy('view')
    setError('')
    try {
      const data = await reports.get<{ rows: unknown[] }>(kind, params)
      setRows(data.rows)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function download() {
    setBusy('download')
    setError('')
    try {
      saveDownload(await reports.download(kind, params), `${sectionLabel(section).replace(/\s+/g, '_')}_${kind}.xlsx`)
    } catch {
      setError('Could not download the report. Check the dates and try again.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Reports</h1>
            <p>View on screen, or download for Excel.</p>
          </div>
        </header>

        <div className="tabs" role="tablist">
          {REPORTS.map((r) => (
            <button
              key={r.kind}
              type="button"
              role="tab"
              className="tab"
              aria-selected={r.kind === kind}
              onClick={() => {
                setKind(r.kind)
                setRows(null)
              }}
            >
              {r.title}
            </button>
          ))}
        </div>
        <p className="muted" style={{ marginBottom: 'var(--space-4)' }}>
          {report.description}
        </p>

        <div className="toolbar">
          {report.range ? (
            <>
              <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          ) : (
            <TextField label="As of" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          )}
          <Button onClick={view} isLoading={busy === 'view'}>
            View
          </Button>
          <Button variant="secondary" onClick={download} isLoading={busy === 'download'}>
            Download Excel
          </Button>
        </div>

        {error && <p className="alert">{error}</p>}
        {rows && (
          <div className="table-wrap">
            <table className="data-table">
              {kind === 'summary' && <SummaryTable rows={rows as SummaryRow[]} />}
              {kind === 'movement' && <MovementTable rows={rows as MovementRow[]} />}
              {kind === 'released' && <ReleasedTable rows={rows as ReleasedRow[]} />}
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

const ItemCells = ({ item }: { item: ItemRef }) => (
  <>
    <td className="muted">{item.itemId}</td>
    <td>{item.name}</td>
    <td>{item.typeDesign || '—'}</td>
    <td>{item.boxNo || '—'}</td>
  </>
)
const ItemHeads = () => (
  <>
    <th>Item ID</th>
    <th>Item</th>
    <th>Type</th>
    <th>Box</th>
  </>
)
const Empty = ({ cols }: { cols: number }) => (
  <tr>
    <td colSpan={cols} className="empty">
      Nothing in this period.
    </td>
  </tr>
)

function SummaryTable({ rows }: { rows: SummaryRow[] }) {
  return (
    <>
      <thead>
        <tr>
          <ItemHeads />
          <th className="num">Ending balance</th>
          <th>Last entry</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.item._id}>
            <ItemCells item={r.item} />
            <td className="num">{formatNumber(r.balance)}</td>
            <td className="muted">{formatDate(r.lastEntryDate)}</td>
          </tr>
        ))}
        {!rows.length && <Empty cols={6} />}
      </tbody>
    </>
  )
}

function MovementTable({ rows }: { rows: MovementRow[] }) {
  return (
    <>
      <thead>
        <tr>
          <ItemHeads />
          <th className="num">Opening</th>
          <th className="num">In</th>
          <th className="num">Out</th>
          <th className="num">Count adj.</th>
          <th className="num">Closing</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.item._id}>
            <ItemCells item={r.item} />
            <td className="num">{formatNumber(r.opening)}</td>
            <td className="num">{r.in ? formatNumber(r.in) : ''}</td>
            <td className="num">{r.out ? formatNumber(r.out) : ''}</td>
            <td className="num">{r.adjusted ? formatNumber(r.adjusted) : ''}</td>
            <td className="num">{formatNumber(r.closing)}</td>
          </tr>
        ))}
        {!rows.length && <Empty cols={9} />}
      </tbody>
    </>
  )
}

function ReleasedTable({ rows }: { rows: ReleasedRow[] }) {
  return (
    <>
      <thead>
        <tr>
          <th>Release</th>
          <th>Date</th>
          <th>Recipient</th>
          <th>Reason</th>
          <th>Item</th>
          <th className="num">Qty</th>
          <th>Approved by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.releaseNo}-${i}`}>
            <td>{r.releaseNo}</td>
            <td>{formatDate(r.date)}</td>
            <td>
              {r.recipient}
              {(r.refNo || r.requestedBy) && <div className="small muted">{[r.refNo, r.requestedBy && `req. by ${r.requestedBy}`].filter(Boolean).join(' · ')}</div>}
            </td>
            <td>{r.reason}</td>
            <td>{r.item.name}</td>
            <td className="num">{formatNumber(r.quantity)}</td>
            <td className="muted">
              {r.approvedBy}
              {r.selfApproved && ' (direct)'}
            </td>
          </tr>
        ))}
        {!rows.length && <Empty cols={7} />}
      </tbody>
    </>
  )
}
