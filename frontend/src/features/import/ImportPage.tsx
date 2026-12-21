import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { SelectField } from '../../components/ui/Fields'
import TextField from '../../components/ui/TextField'
import { importWorkbook, users as usersApi, type ImportReport } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import { useQuery } from '../../hooks/useQuery'
import { useAuth } from '../auth/useAuth'
import { useSection } from '../section/useSection'
import { sectionLabel } from '../../utils/sections'
import { formatNumber } from '../../utils/format'

// The manager brings an old stock workbook (an Inventory sheet in the EBR_Inventory_Giveaways.xlsm
// layout) into the user's section they have open. First a check that saves nothing, then the import.
// Only into an empty section: test data is cleared outside the app (npm run wipe:section).
export default function ImportPage() {
  const { user } = useAuth()
  const { section, ownerId, owners } = useSection()
  const owner = owners.find((o) => o._id === ownerId)
  const label = `${sectionLabel(section)} of ${owner?.name ?? user!.name}`
  const users = useQuery(usersApi.list, [])
  const [file, setFile] = useState<File | null>(null)
  const [filedBy, setFiledBy] = useState(owner?.isActive ? owner._id : user!._id)
  const [report, setReport] = useState<ImportReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'' | 'check' | 'import'>('')
  const [isConfirming, setIsConfirming] = useState(false)

  const filerOptions = (users.data ?? []).filter((u) => u.isActive).map((u) => ({ value: u._id, label: `${u.name} (${u.userId})` }))
  const canImport = report && !report.saved && !report.problems.length && !report.mismatches.length

  async function run(apply: boolean) {
    if (!file) return setError('Choose the workbook file first')
    setBusy(apply ? 'import' : 'check')
    setError('')
    try {
      setReport(await importWorkbook(file, { filedBy, apply }))
      setIsConfirming(false)
    } catch (err) {
      setError(getErrorMessage(err))
      setIsConfirming(false)
    } finally {
      setBusy('')
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    run(false)
  }

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Import workbook</h1>
            <p>
              Brings an old stock workbook into <strong>{label}</strong>: its items, stock received and releases. Only into an empty section. To import another user's file, open their stock in the sidebar first.
            </p>
          </div>
        </header>

        <form className="card import-form" onSubmit={handleSubmit} noValidate>
          <div className="form-stack">
            <TextField
              label="Workbook (.xlsm or .xlsx)"
              type="file"
              accept=".xlsm,.xlsx"
              hint="Its Inventory sheet is read: item, box, type, date, customer, IN/OUT, quantity and ending balance."
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                setReport(null)
                setError('')
              }}
            />
            <SelectField
              label="Releases filed by"
              options={filerOptions}
              value={filedBy}
              onChange={(e) => {
                setFiledBy(e.target.value)
                setReport(null)
              }}
              hint="Who the imported releases are recorded as filed by. You are recorded as the approver."
            />
            {error && <p className="alert">{error}</p>}
            <div>
              <Button type="submit" variant="secondary" isLoading={busy === 'check'} disabled={!file || !!busy}>
                Check file
              </Button>
            </div>
          </div>
        </form>

        {report && <ReportCard report={report} label={label} />}

        {canImport && (
          <div className="import-actions">
            <Button onClick={() => setIsConfirming(true)}>Import into {label}</Button>
          </div>
        )}

        {isConfirming && report && (
          <ConfirmDialog
            title={`Import into ${label}?`}
            tone="primary"
            confirmLabel="Import"
            cancelLabel="Back"
            isBusy={busy === 'import'}
            onConfirm={() => run(true)}
            onCancel={() => setIsConfirming(false)}
            message={
              <p>
                {formatNumber(report.items)} items, {formatNumber(report.stockIns)} stock-in entries and {formatNumber(report.releases)} releases ({formatNumber(report.piecesOut)} pcs out) will be saved in {label}.
              </p>
            }
          />
        )}
      </div>
    </div>
  )
}

function ReportCard({ report, label }: { report: ImportReport; label: string }) {
  const blocked = report.problems.length > 0 || report.mismatches.length > 0
  return (
    <section className="card import-report">
      <h2>{report.saved ? `Imported into ${label}` : 'What the file holds'}</h2>
      {report.saved ? (
        <p className="alert alert-success">
          Saved. Every balance matches the workbook. See the <Link to="/items">items</Link> and <Link to="/releases?tab=approved">releases</Link>.
        </p>
      ) : blocked ? (
        <p className="alert">Nothing can be imported until the problems below are fixed in the workbook.</p>
      ) : (
        <p className="alert alert-success">Every balance matches the workbook. Nothing has been saved yet.</p>
      )}
      <dl className="details">
        <dt>Items</dt>
        <dd>
          {formatNumber(report.items)}
          {report.itemIds && ` (${report.itemIds.first} to ${report.itemIds.last})`}
        </dd>
        <dt>Stock received</dt>
        <dd>{formatNumber(report.stockIns)} entries</dd>
        <dt>Releases</dt>
        <dd>
          {formatNumber(report.releases)} ({formatNumber(report.piecesOut)} pcs out)
          {report.releaseNos && `, ${report.releaseNos.first} to ${report.releaseNos.last}`}
        </dd>
      </dl>
      <Notes title="Problems" tone="danger" lines={report.problems} />
      <Notes title="Balances that differ" tone="danger" lines={report.mismatches} />
      <Notes title="Fixed on the way in (worth checking)" lines={report.fixes} />
      {report.suffixed > 0 && (
        <p className="small muted">
          {report.suffixed} items end in " - 1", " - 2"…; they're kept as separate items. Rename or merge them later if they're one.
        </p>
      )}
    </section>
  )
}

function Notes({ title, lines, tone }: { title: string; lines: string[]; tone?: 'danger' }) {
  if (!lines.length) return null
  return (
    <>
      <h3 className={`section-title ${tone === 'danger' ? 'text-danger' : ''}`}>
        {title} ({lines.length})
      </h3>
      <ul className="small import-notes">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  )
}
