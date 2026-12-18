import { Link } from 'react-router-dom'
import { dashboard } from '../../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { useQuery } from '../../hooks/useQuery'
import { formatDate, formatNumber } from '../../utils/format'
import type { Release } from '../../api/types'

const linesText = (release: Release) =>
  release.lines.map((l) => `${l.quantity} × ${l.item?.name ?? 'item'}`).join(', ')

// A card's title, with how many there are (when given) and a link to the full list.
function CardHeader({ title, count, to }: { title: string; count?: number; to: string }) {
  return (
    <div className="card-header">
      <h2>
        {title}
        {count ? <span className="card-count">{formatNumber(count)}</span> : null}
      </h2>
      <Link to={to} className="card-link">
        View all
      </Link>
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
  const { data, error, isLoading } = useQuery(dashboard, [], { refreshMs: 60_000 })

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Dashboard</h1>
            <p>Hello, {user!.name}.</p>
          </div>
        </header>
        {error && <p className="alert">{error}</p>}
        {isLoading && !data && <p className="muted">Loading…</p>}
        {data && (
          <>
            <div className="stat-cards">
              <Link to="/releases" className={`stat-card ${data.pendingCount ? 'is-attention' : ''}`}>
                <span className="stat-card-value">{formatNumber(data.pendingCount)}</span>
                <span className="stat-card-label">{isAdmin ? 'Waiting for your approval' : 'Waiting for approval'}</span>
              </Link>
              <Link to="/reports" className="stat-card">
                <span className="stat-card-value">{formatNumber(data.releasedThisMonth)}</span>
                <span className="stat-card-label">Pieces released this month</span>
              </Link>
              <Link to="/items" className="stat-card">
                <span className="stat-card-value">{formatNumber(data.itemCount)}</span>
                <span className="stat-card-label">Items</span>
              </Link>
              <Link to="/items?stock=out" className={`stat-card ${data.outOfStock ? 'is-attention' : ''}`}>
                <span className="stat-card-value">{formatNumber(data.outOfStock)}</span>
                <span className="stat-card-label">Out of stock</span>
              </Link>
            </div>

            {/* To act on (left), what went out lately (right). One column on narrow screens. */}
            <div className="dashboard-grid">
              <div className="dashboard-column">
                <section className="card">
                  <CardHeader title="Waiting for approval" count={data.pendingCount} to="/releases" />
                  {data.pending.length === 0 ? (
                    <p className="muted">Nothing is waiting.</p>
                  ) : (
                    <ul className="list-plain list-divided">
                      {data.pending.map((r) => (
                        <li key={r._id}>
                          <Link to={`/releases?open=${r._id}`}>
                            <strong>{r.releaseNo}</strong> · {r.recipient}
                          </Link>
                          <div className="small muted">
                            {linesText(r)} · filed by {r.createdBy?.name} on {formatDate(r.createdAt)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="card">
                  <CardHeader title="Low stock" count={data.lowStock.length} to="/items?stock=low" />
                  {data.lowStock.length === 0 ? (
                    <p className="muted">No items are at or below their alert level.</p>
                  ) : (
                    <ul className="list-plain list-divided">
                      {data.lowStock.map((item) => (
                        <li key={item._id}>
                          <Link to={`/items?open=${item._id}`}>{item.name}</Link>
                          <div className="small muted">
                            {formatNumber(item.available)} available · alert at {item.lowStockThreshold} · Box {item.boxNo || '—'}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <section className="card">
                <CardHeader title="Recently released" to="/releases?tab=approved" />
                {data.recent.length === 0 ? (
                  <p className="muted">Nothing released yet.</p>
                ) : (
                  <ul className="list-plain list-divided">
                    {data.recent.map((r) => (
                      <li key={r._id}>
                        <Link to={`/releases?open=${r._id}`}>
                          <strong>{r.releaseNo}</strong> · {r.recipient}
                        </Link>
                        <div className="small muted">
                          {linesText(r)} · {formatDate(r.date)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
