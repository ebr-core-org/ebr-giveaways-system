import { useState } from 'react'
import { Link } from 'react-router-dom'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { items as itemsApi, stock } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Entry } from '../../api/types'
import { useQuery } from '../../hooks/useQuery'
import { useSection } from '../section/useSection'
import { formatDate, formatMomentDate, formatNumber } from '../../utils/format'
import { entryDetails } from '../../utils/entries'
import ItemFormPanel from './ItemFormPanel'
import CountPanel from '../stock/CountPanel'
import ReceivePanel from '../stock/ReceivePanel'

// One item: its details and its stock card (every entry with the
// balance after it). Edit, receive, count and archive from here,
// except in stock that is view only.
export default function ItemPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { canEdit } = useSection()
  const { data, error, reload } = useQuery(() => itemsApi.get(id), [id])
  const facets = useQuery(itemsApi.facets, [])
  const [mode, setMode] = useState<'view' | 'edit' | 'count' | 'receive'>('view')
  const [rollback, setRollback] = useState<Entry | null>(null)
  const [actionError, setActionError] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  const changed = () => {
    setMode('view')
    reload()
    onChanged()
  }

  if (data && mode === 'edit') {
    return <ItemFormPanel item={data.item} types={facets.data?.types ?? []} boxes={facets.data?.boxes ?? []} onClose={() => setMode('view')} onSaved={changed} />
  }
  if (data && mode === 'count') return <CountPanel item={data.item} onClose={() => setMode('view')} onSaved={changed} />
  if (data && mode === 'receive') return <ReceivePanel initialItem={data.item} onClose={() => setMode('view')} onSaved={changed} />

  async function run(action: () => Promise<unknown>) {
    setIsBusy(true)
    setActionError('')
    try {
      await action()
      setRollback(null)
      changed()
    } catch (err) {
      setActionError(getErrorMessage(err))
    } finally {
      setIsBusy(false)
    }
  }

  const item = data?.item
  return (
    <SidePanel
      title={item?.name ?? 'Item'}
      subtitle={item ? `${item.itemId} · ${item.typeDesign || 'No type'} · Box ${item.boxNo || '—'}` : undefined}
      onClose={onClose}
      footer={
        canEdit && item && !item.archivedAt ? (
          <>
            <Button variant="secondary" onClick={() => setMode('edit')}>
              Edit
            </Button>
            <Button variant="secondary" onClick={() => setMode('count')}>
              Count
            </Button>
            <Button variant="secondary" onClick={() => setMode('receive')}>
              Receive
            </Button>
          </>
        ) : undefined
      }
    >
      {error && <p className="alert">{error}</p>}
      {actionError && !rollback && <p className="alert">{actionError}</p>}
      {item && data && (
        <>
          {item.archivedAt && <p className="alert">Archived on {formatMomentDate(item.archivedAt)}. It's hidden from lists and takes no new entries.</p>}
          <dl className="details">
            <dt>On hand</dt>
            <dd>
              <strong>{formatNumber(item.balance)}</strong>
            </dd>
            {item.lowStockThreshold != null && (
              <>
                <dt>Low stock alert</dt>
                <dd>at {item.lowStockThreshold} or fewer</dd>
              </>
            )}
            {item.notes && (
              <>
                <dt>Notes</dt>
                <dd>{item.notes}</dd>
              </>
            )}
          </dl>

          {canEdit && !item.archivedAt && item.balance > 0 && (
            <p style={{ marginTop: 'var(--space-4)' }}>
              <Link to={`/releases?new=${item._id}`}>Release this item →</Link>
            </p>
          )}

          <h3 className="section-title">Stock card</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th className="num">Qty</th>
                  <th className="num">Balance</th>
                  <th>Details</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...data.entries].reverse().map((entry) => (
                  <tr key={entry._id}>
                    <td>{formatDate(entry.date)}</td>
                    <td>
                      <Badge kind={entry.type} />
                    </td>
                    <td className="num">{entry.type === 'ADJUST' ? '' : formatNumber(entry.quantity)}</td>
                    <td className="num">{formatNumber(entry.endingBalance)}</td>
                    <td className="small">
                      {entryDetails(entry)}
                      {entry.createdBy && <div className="muted">by {entry.createdBy.name}</div>}
                    </td>
                    <td>
                      {canEdit && entry.type !== 'OUT' && (
                        <Button variant="ghost" size="sm" onClick={() => setRollback(entry)}>
                          Roll back
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {data.entries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="empty">
                      No entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <p style={{ marginTop: 'var(--space-5)' }}>
              {item.archivedAt ? (
                <Button variant="secondary" isLoading={isBusy} onClick={() => run(() => itemsApi.restore(item._id))}>
                  Restore item
                </Button>
              ) : (
                <Button variant="ghost" isLoading={isBusy} onClick={() => run(() => itemsApi.archive(item._id))}>
                  Archive item
                </Button>
              )}
            </p>
          )}
        </>
      )}

      {rollback && (
        <ConfirmDialog
          title="Roll back this entry?"
          message={
            <p>
              The {rollback.type === 'IN' ? `receipt of ${formatNumber(rollback.quantity)}` : 'count'} on {formatDate(rollback.date)} will be removed and
              the balances worked out again. This is recorded in the Activity log.
            </p>
          }
          confirmLabel="Roll back"
          isBusy={isBusy}
          error={actionError}
          onConfirm={() => run(() => stock.rollback(rollback._id))}
          onCancel={() => {
            setRollback(null)
            setActionError('')
          }}
        />
      )}
    </SidePanel>
  )
}
