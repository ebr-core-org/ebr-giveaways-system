import { Link } from 'react-router-dom'
import { dashboard } from '../../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { useQuery } from '../../hooks/useQuery'
import { formatDate, formatNumber } from '../../utils/format'
import type { Release } from '../../api/types'

const linesText = (release: Release) =>
  release.lines.map((l) => `${l.quantity} × ${l.item?.name ?? 'item'}`).join(', ')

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

            <div className="panel-grid">
              <section className="card">
                <h2>Waiting for approval</h2>
                {data.pending.length === 0 ? (
                  <p className="muted">Nothing is waiting.</p>
                ) : (
                  <ul className="list-plain">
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
                <h2>Low stock</h2>
                {data.lowStock.length === 0 ? (
                  <p className="muted">No items are at or below their alert level.</p>
                ) : (
                  <ul className="list-plain">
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

              <section className="card">
                <h2>Recently released</h2>
                {data.recent.length === 0 ? (
                  <p className="muted">Nothing released yet.</p>
                ) : (
                  <ul className="list-plain">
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
