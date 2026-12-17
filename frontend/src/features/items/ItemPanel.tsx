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
import { useAuth } from '../auth/useAuth'
import { formatDate, formatNumber } from '../../utils/format'
import { entryDetails } from '../../utils/entries'
import ItemFormPanel from './ItemFormPanel'
import CountPanel from '../stock/CountPanel'
import ReceivePanel from '../stock/ReceivePanel'

// One item: its details, what can be released, its stock card (every entry with the balance
// after it), and the requests holding it. Edit, receive, count and archive from here.
export default function ItemPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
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
        item && !item.archivedAt ? (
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
          {item.archivedAt && <p className="alert">Archived on {formatDate(item.archivedAt)}. It's hidden from lists and takes no new entries.</p>}
          <dl className="details">
            <dt>On hand</dt>
            <dd>
              <strong>{formatNumber(item.balance)}</strong>
            </dd>
            <dt>Held by requests</dt>
            <dd>{formatNumber(item.pending)}</dd>
            <dt>Available to release</dt>
            <dd>
              <strong>{formatNumber(item.available)}</strong>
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

          {!item.archivedAt && item.available > 0 && (
            <p style={{ marginTop: 'var(--space-4)' }}>
              <Link to={`/releases?new=${item._id}`}>Release this item →</Link>
            </p>
          )}

          {data.pending.length > 0 && (
            <>
              <h3 className="section-title">Waiting for approval</h3>
              <ul className="list-plain small">
                {data.pending.map((r) => (
                  <li key={r._id}>
                    <Link to={`/releases?open=${r._id}`}>{r.releaseNo}</Link> · {r.recipient} ·{' '}
                    {r.lines.find((l) => (typeof l.item === 'string' ? l.item : l.item._id) === item._id)?.quantity} pcs
                  </li>
                ))}
              </ul>
            </>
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
                  {isAdmin && <th />}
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
                    {isAdmin && (
                      <td>
                        {entry.type !== 'OUT' && (
                          <Button variant="ghost" size="sm" onClick={() => setRollback(entry)}>
                            Roll back
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {data.entries.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 6 : 5} className="empty">
                      No entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {isAdmin && (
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
