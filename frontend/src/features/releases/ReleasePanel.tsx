import { useState } from 'react'
import { Link } from 'react-router-dom'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import StatusPill from '../../components/ui/StatusPill'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { releases } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import { useQuery } from '../../hooks/useQuery'
import { useSection } from '../section/useSection'
import { formatDate, formatMomentDate, formatNumber } from '../../utils/format'
import EditReleasePanel from './EditReleasePanel'

// One release: what, to whom and why. Its details can be corrected; one with the wrong items,
// quantities or date, or entered by mistake, can be voided, with a reason
// (not in stock that is view only).
export default function ReleasePanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { canEdit } = useSection()
  const { data: release, error, setData } = useQuery(() => releases.get(id), [id])
  const [isEditing, setIsEditing] = useState(false)
  const [isVoiding, setIsVoiding] = useState(false)
  const [note, setNote] = useState('')
  const [voidError, setVoidError] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  function closeDialog() {
    setIsVoiding(false)
    setVoidError('')
    setNote('')
  }

  async function handleVoid() {
    if (!note.trim()) return setVoidError('Say why')
    setIsBusy(true)
    setVoidError('')
    try {
      setData(await releases.void(id, note))
      closeDialog()
      onChanged()
    } catch (err) {
      setVoidError(getErrorMessage(err))
    } finally {
      setIsBusy(false)
    }
  }

  if (release && isEditing) {
    return (
      <EditReleasePanel
        release={release}
        onClose={() => setIsEditing(false)}
        onSaved={(saved) => {
          setData(saved)
          setIsEditing(false)
          onChanged()
        }}
      />
    )
  }

  const total = release?.lines.reduce((sum, l) => sum + l.quantity, 0) ?? 0

  return (
    <SidePanel
      title={release ? release.releaseNo : 'Release'}
      subtitle={release ? `${release.recipient} · ${formatDate(release.date)}` : undefined}
      onClose={onClose}
      footer={
        canEdit &&
        release?.status === 'released' && (
          <>
            <Button variant="ghost" onClick={() => setIsVoiding(true)}>
              Void release
            </Button>
            <Button variant="secondary" onClick={() => setIsEditing(true)}>
              Edit details
            </Button>
          </>
        )
      }
    >
      {error && <p className="alert">{error}</p>}
      {release && (
        <>
          <p style={{ marginBottom: 'var(--space-4)' }}>
            <StatusPill status={release.status} />
          </p>
          <dl className="details">
            <dt>Recipient</dt>
            <dd>{release.recipient}</dd>
            <dt>Reason</dt>
            <dd>{release.reason}</dd>
            {release.refNo && (
              <>
                <dt>DR / OR no.</dt>
                <dd>{release.refNo}</dd>
              </>
            )}
            {release.requestedBy && (
              <>
                <dt>Requested by</dt>
                <dd>{release.requestedBy}</dd>
              </>
            )}
            <dt>Approved by</dt>
            <dd>{release.approvedBy || '—'}</dd>
            <dt>Release date</dt>
            <dd>{formatDate(release.date)}</dd>
            <dt>Recorded by</dt>
            <dd>
              {release.createdBy?.name} on {formatMomentDate(release.createdAt)}
            </dd>
            {release.editedBy && (
              <>
                <dt>Last edited by</dt>
                <dd>
                  {release.editedBy.name} on {formatMomentDate(release.editedAt)}
                </dd>
              </>
            )}
            {release.voidedBy && (
              <>
                <dt>Voided by</dt>
                <dd>
                  {release.voidedBy.name} on {formatMomentDate(release.voidedAt)}
                </dd>
              </>
            )}
            {release.voidNote && (
              <>
                <dt>Why</dt>
                <dd>{release.voidNote}</dd>
              </>
            )}
            {release.notes && (
              <>
                <dt>Notes</dt>
                <dd>{release.notes}</dd>
              </>
            )}
          </dl>

          <h3 className="section-title">Items ({formatNumber(total)} pcs)</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Box</th>
                  <th className="num">Qty</th>
                </tr>
              </thead>
              <tbody>
                {release.lines.map((line) => (
                  <tr key={line.item._id}>
                    <td>
                      <Link to={`/items?open=${line.item._id}`}>{line.item.name}</Link>
                      <div className="small muted">{line.item.itemId}</div>
                    </td>
                    <td>{line.item.boxNo || '—'}</td>
                    <td className="num">{formatNumber(line.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {isVoiding && release && (
        <ConfirmDialog
          title="Void this release?"
          tone="danger"
          confirmLabel="Void"
          cancelLabel="Back"
          isBusy={isBusy}
          error={voidError}
          onConfirm={handleVoid}
          onCancel={closeDialog}
          message={
            <>
              <p>
                {release.releaseNo} to {release.recipient}: {formatNumber(total)} pcs. Use this for a release entered by mistake: the items go back into stock.
              </p>
              <textarea
                className="field-input field-textarea"
                style={{ marginTop: 'var(--space-3)' }}
                aria-label="Why"
                placeholder="Why? (required)"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </>
          }
        />
      )}
    </SidePanel>
  )
}
