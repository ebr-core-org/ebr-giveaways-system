import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import type { Entry, Item } from '../../api/types'
import ReleasesPage from '../releases/ReleasesPage'
import { SectionContext } from '../section/SectionContext'
import ItemsPage from './ItemsPage'

const item = { _id: 'i1', itemId: 'GA-00001', name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '29', notes: '', lowStockThreshold: null, balance: 10, archivedAt: null } as unknown as Item
const entry = { _id: 't1', item: 'i1', date: '2026-12-01T00:00:00.000Z', type: 'IN', quantity: 10, source: 'Goodyear', notes: '', endingBalance: 10 } as Entry
const CHANGES = /Add item|Receive|Edit|Count|Archive item|Roll back|New release|^Release$/

function renderAt(url: string, canEdit: boolean) {
  render(
    <SectionContext.Provider value={{ section: 'giveaways', ownerId: 'e1', stockName: 'Giveaways', owners: [], canEdit, setScope: vi.fn(), reloadOwners: vi.fn() }}>
      <MemoryRouter initialEntries={[url]}>{url.startsWith('/items') ? <ItemsPage /> : <ReleasesPage />}</MemoryRouter>
    </SectionContext.Provider>,
  )
}

beforeEach(() => {
  const page = { page: 1, limit: 50, total: 1, totalPages: 1 }
  server.use(
    http.get('/api/items/facets', () => HttpResponse.json({ types: [], boxes: [] })),
    http.get('/api/items/i1', () => HttpResponse.json({ item, entries: [entry] })),
    http.get('/api/items', () => HttpResponse.json({ ...page, items: [item] })),
    http.get('/api/releases', () => HttpResponse.json({ ...page, total: 0, releases: [] })),
  )
})

describe("someone else's stock (view only)", () => {
  it('shows an item and its stock card with nothing to change it', async () => {
    renderAt('/items?open=i1', false)
    expect(await screen.findByText('Stock card')).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: CHANGES })).toEqual([])
    expect(screen.queryByText(/Release this item/)).not.toBeInTheDocument()
  })

  it('has the buttons for the owner', async () => {
    renderAt('/items?open=i1', true)
    expect(await screen.findByText('Stock card')).toBeInTheDocument()
    const names = screen.getAllByRole('button', { name: CHANGES }).map((b) => b.textContent)
    expect(names).toEqual(expect.arrayContaining(['Receive stock', 'Add item', 'Edit', 'Count', 'Receive', 'Roll back', 'Archive item']))
  })

  it.each(['/items?panel=new', '/items?panel=receive', '/releases?new=1'])('opens no form from the link %s', async (url) => {
    renderAt(url, false)
    expect(await screen.findByText(url.startsWith('/items') ? 'GY Cap Blue' : 'No releases match.')).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: CHANGES })).toEqual([])
  })
})
