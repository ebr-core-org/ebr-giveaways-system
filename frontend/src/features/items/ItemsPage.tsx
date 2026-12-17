import { useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { SelectField } from '../../components/ui/Fields'
import Pagination from '../../components/ui/Pagination'
import { items as itemsApi, type ItemQuery } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { formatDate, formatNumber } from '../../utils/format'
import ItemPanel from './ItemPanel'
import ItemFormPanel from './ItemFormPanel'
import ReceivePanel from '../stock/ReceivePanel'

const STOCK_OPTIONS = [
  { value: 'in', label: 'Available' },
  { value: 'out', label: 'None available' },
  { value: 'low', label: 'Low stock' },
]
const SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'box', label: 'Box number' },
  { value: 'stock', label: 'Stock, lowest first' },
  { value: 'recent', label: 'Latest entry' },
]

// The Items list. Filters live in the URL, so a link or Back keeps them.
// ?open=<id> shows an item's panel; ?panel=new|receive opens the add-item or receive form.
export default function ItemsPage() {
  const [params, setParams] = useSearchParams()
  const query: ItemQuery = {
    search: params.get('search') ?? '',
    type: params.get('type') ?? '',
    box: params.get('box') ?? '',
    stock: (params.get('stock') ?? '') as ItemQuery['stock'],
    archived: (params.get('archived') ?? '') as ItemQuery['archived'],
    sort: params.get('sort') ?? 'name',
    page: Number(params.get('page')) || 1,
  }
  const searchTimer = useRef<number | undefined>(undefined)
  const openId = params.get('open')
  const panel = params.get('panel')

  const list = useQuery(() => itemsApi.list(query), [params.toString().replace(/&?(open|panel)=[^&]*/g, '')])
  const facets = useQuery(itemsApi.facets, [])

  // Changes a filter (and goes back to page 1), keeping the rest of the URL.
  function set(changes: Record<string, string | null>, { keepPage = false } = {}) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!keepPage && !('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }
  const closePanel = () => set({ open: null, panel: null }, { keepPage: true })
  const afterChange = () => {
    list.reload()
    facets.reload()
  }

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Items</h1>
            <p>Every giveaway, where it's kept, and how many can still be released.</p>
          </div>
          <div className="page-actions">
            <Button variant="secondary" onClick={() => set({ panel: 'receive', open: null }, { keepPage: true })}>
              Receive stock
            </Button>
            <Button onClick={() => set({ panel: 'new', open: null }, { keepPage: true })}>Add item</Button>
          </div>
        </header>

        <div className="toolbar">
          <TextField
            className="toolbar-search"
            label="Search"
            placeholder="Name, item ID, type or box"
            defaultValue={query.search}
            // Searches when typing pauses, without a reload per key.
            onChange={(e) => {
              const value = e.target.value
              window.clearTimeout(searchTimer.current)
              searchTimer.current = window.setTimeout(() => set({ search: value.trim() || null }), 300)
            }}
          />
          <SelectField label="Type" placeholder="All types" options={facets.data?.types ?? []} value={query.type} onChange={(e) => set({ type: e.target.value })} />
          <SelectField label="Box" placeholder="All boxes" options={facets.data?.boxes ?? []} value={query.box} onChange={(e) => set({ box: e.target.value })} />
          <SelectField label="Stock" placeholder="Any" options={STOCK_OPTIONS} value={query.stock} onChange={(e) => set({ stock: e.target.value })} />
          <SelectField label="Sort by" options={SORT_OPTIONS} value={query.sort} onChange={(e) => set({ sort: e.target.value === 'name' ? null : e.target.value })} />
          <SelectField
            label="Show"
            options={[
              { value: '', label: 'Active items' },
              { value: '1', label: 'Archived items' },
            ]}
            value={query.archived}
            onChange={(e) => set({ archived: e.target.value })}
          />
        </div>

        {list.error && <p className="alert">{list.error}</p>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item ID</th>
                <th>Name</th>
                <th>Type</th>
                <th>Box</th>
                <th className="num">On hand</th>
                <th className="num">Pending</th>
                <th className="num">Available</th>
                <th>Last entry</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.rows.map((item) => (
                <tr
                  key={item._id}
                  className={`is-clickable ${item._id === openId ? 'is-selected' : ''}`}
                  onClick={() => set({ open: item._id, panel: null }, { keepPage: true })}
                >
                  <td className="muted">{item.itemId}</td>
                  <td>
                    <button type="button" className="link-button" onClick={() => set({ open: item._id, panel: null }, { keepPage: true })}>
                      {item.name}
                    </button>
                  </td>
                  <td>{item.typeDesign || '—'}</td>
                  <td>{item.boxNo || '—'}</td>
                  <td className="num">{formatNumber(item.balance)}</td>
                  <td className="num muted">{item.pending ? formatNumber(item.pending) : '—'}</td>
                  <td className="num">
                    <strong className={item.available <= 0 ? 'text-danger' : item.lowStockThreshold != null && item.available <= item.lowStockThreshold ? 'text-warning' : ''}>
                      {formatNumber(item.available)}
                    </strong>
                  </td>
                  <td className="muted">{formatDate(item.lastTransactionDate)}</td>
                </tr>
              ))}
              {list.data && list.data.rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="empty">
                    No items match these filters.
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
        {list.data && <Pagination page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={(page) => set({ page: String(page) }, { keepPage: true })} />}
      </div>

      {openId && <ItemPanel key={openId} id={openId} onClose={closePanel} onChanged={afterChange} />}
      {panel === 'new' && (
        <ItemFormPanel
          types={facets.data?.types ?? []}
          boxes={facets.data?.boxes ?? []}
          onClose={closePanel}
          onSaved={(item) => {
            afterChange()
            set({ panel: null, open: item._id }, { keepPage: true })
          }}
        />
      )}
      {panel === 'receive' && <ReceivePanel onClose={closePanel} onSaved={afterChange} />}
    </div>
  )
}
