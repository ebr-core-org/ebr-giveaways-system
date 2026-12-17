import { useState } from 'react'
import { Link } from 'react-router-dom'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import StatusPill from '../../components/ui/StatusPill'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { releases } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import { useQuery } from '../../hooks/useQuery'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatNumber } from '../../utils/format'

type Action = 'approve' | 'reject' | 'cancel' | 'void'

const ACTIONS: Record<Action, { title: string; confirm: string; tone: 'primary' | 'danger'; needsNote: boolean; message: string }> = {
  approve: { title: 'Approve this release?', confirm: 'Approve', tone: 'primary', needsNote: false, message: 'The items leave stock on the release date.' },
  reject: { title: 'Reject this request?', confirm: 'Reject', tone: 'danger', needsNote: true, message: 'Nothing leaves stock, and the items held for it are freed.' },
  cancel: { title: 'Cancel this request?', confirm: 'Cancel request', tone: 'danger', needsNote: false, message: 'Nothing leaves stock, and the items held for it are freed.' },
  void: { title: 'Void this release?', confirm: 'Void', tone: 'danger', needsNote: true, message: 'Use this for a release entered by mistake: the items go back into stock.' },
}

// One release: what, to whom, why, and its approval. The manager approves, rejects or voids;
// whoever filed a pending request can cancel it.
export default function ReleasePanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
  const { data: release, error, setData } = useQuery(() => releases.get(id), [id])
  const [action, setAction] = useState<Action | null>(null)
  const [note, setNote] = useState('')
  const [actionError, setActionError] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  async function run() {
    if (!release || !action) return
    if (ACTIONS[action].needsNote && !note.trim()) return setActionError('Say why')
    setIsBusy(true)
    setActionError('')
    try {
      const updated =
        action === 'approve'
          ? await releases.approve(release._id)
          : action === 'reject'
            ? await releases.reject(release._id, note)
            : action === 'cancel'
              ? await releases.cancel(release._id)
              : await releases.void(release._id, note)
      setData(updated)
      setAction(null)
      setNote('')
      onChanged()
    } catch (err) {
      setActionError(getErrorMessage(err))
    } finally {
      setIsBusy(false)
    }
  }

  const isMine = release?.createdBy?._id === user!._id
  const total = release?.lines.reduce((sum, l) => sum + l.quantity, 0) ?? 0

  return (
    <SidePanel
      title={release ? release.releaseNo : 'Release'}
      subtitle={release ? `${release.recipient} · ${formatDate(release.date)}` : undefined}
      onClose={onClose}
      footer={
        release && (
          <>
            {release.status === 'pending' && (isAdmin || isMine) && (
              <Button variant="ghost" onClick={() => setAction('cancel')}>
                Cancel request
              </Button>
            )}
            {release.status === 'pending' && isAdmin && (
              <>
                <Button variant="danger" onClick={() => setAction('reject')}>
                  Reject
                </Button>
                <Button onClick={() => setAction('approve')}>Approve</Button>
              </>
            )}
            {release.status === 'approved' && isAdmin && (
              <Button variant="ghost" onClick={() => setAction('void')}>
                Void release
              </Button>
            )}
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
            <dt>Release date</dt>
            <dd>{formatDate(release.date)}</dd>
            <dt>Filed by</dt>
            <dd>
              {release.createdBy?.name} on {formatDate(release.createdAt)}
            </dd>
            {release.decidedBy && (
              <>
                <dt>{release.status === 'rejected' ? 'Rejected by' : release.status === 'cancelled' ? 'Cancelled by' : 'Approved by'}</dt>
                <dd>
                  {release.decidedBy.name}
                  {release.selfApproved && release.status !== 'cancelled' && ' (released directly)'} on {formatDate(release.decidedAt)}
                </dd>
              </>
            )}
            {release.voidedBy && (
              <>
                <dt>Voided by</dt>
                <dd>
                  {release.voidedBy.name} on {formatDate(release.voidedAt)}
                </dd>
              </>
            )}
            {release.decisionNote && (
              <>
                <dt>Why</dt>
                <dd>{release.decisionNote}</dd>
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
                  {release.status === 'pending' && <th className="num">On hand</th>}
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
                    {release.status === 'pending' && <td className="num muted">{formatNumber(line.item.balance)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {action && release && (
        <ConfirmDialog
          title={ACTIONS[action].title}
          tone={ACTIONS[action].tone}
          confirmLabel={ACTIONS[action].confirm}
          cancelLabel="Back"
          isBusy={isBusy}
          error={actionError}
          onConfirm={run}
          onCancel={() => {
            setAction(null)
            setActionError('')
            setNote('')
          }}
          message={
            <>
              <p>
                {release.releaseNo} to {release.recipient}: {formatNumber(total)} pcs. {ACTIONS[action].message}
              </p>
              {ACTIONS[action].needsNote && (
                <textarea
                  className="field-input field-textarea"
                  style={{ marginTop: 'var(--space-3)' }}
                  aria-label="Why"
                  placeholder="Why? (required)"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </>
          }
        />
      )}
    </SidePanel>
  )
}
