import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { items } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { AuthContext } from '../../features/auth/AuthContext'
import ThemeProvider from '../../features/theme/ThemeProvider'
import type { Owner, User } from '../../api/types'
import AppLayout from './AppLayout'

const manager: User = { _id: 'm1', userId: 'manager', name: 'Manager', role: 'admin', isActive: true }
const cedav: User = { _id: 'e1', userId: 'cedav', name: 'Cedav Caryl', role: 'encoder', isActive: true }
const maria: User = { _id: 'e2', userId: 'maria', name: 'Maria Cruz', role: 'encoder', isActive: true }
const owners: Owner[] = [
  { ...cedav, pending: { giveaways: 0, office: 0 } },
  { ...manager, pending: { giveaways: 0, office: 0 } },
  { ...maria, pending: { giveaways: 0, office: 2 } },
]

// The scope each page load asked for: "owner/section".
let asked: string[]

function Page() {
  useQuery(() => items.list({}), [])
  return <p>Page</p>
}

function renderAs(user: User) {
  render(
    <ThemeProvider>
      <AuthContext.Provider value={{ user, isLoading: false, login: vi.fn(), logout: vi.fn() }}>
        <MemoryRouter>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Page />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </ThemeProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  asked = []
  server.use(
    http.get('/api/owners', () => HttpResponse.json({ owners })),
    http.get('/api/releases', () => HttpResponse.json({ releases: [], page: 1, total: 0, totalPages: 1 })),
    http.get('/api/items', ({ request }) => {
      asked.push(`${request.headers.get('X-Owner')}/${request.headers.get('X-Section')}`)
      return HttpResponse.json({ items: [], page: 1, limit: 50, total: 0, totalPages: 1 })
    }),
  )
})

describe('switching stock in the sidebar', () => {
  it('lets an encoder switch between their own Giveaways and Office Supplies', async () => {
    renderAs(cedav)
    await waitFor(() => expect(asked).toEqual(['null/giveaways']))
    await userEvent.click(screen.getByRole('button', { name: /Section: Giveaways/ }))
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(2)
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Office Supplies/ }))
    await waitFor(() => expect(asked).toEqual(['null/giveaways', 'null/office']))
    expect(screen.getByText('EBR Office Supplies')).toBeInTheDocument()
  })

  it("lets the manager open another user's stock, and shows what waits there", async () => {
    renderAs(manager)
    // Starts on the first encoder, never on nobody's or the wrong person's.
    await waitFor(() => expect(asked).toEqual(['e1/giveaways']))
    const trigger = screen.getByRole('button', { name: /Cedav Caryl.*Giveaways.*2 waiting for approval in other stock/ })
    await userEvent.click(trigger)
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(6)
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Office Supplies.*2 waiting/ }))
    await waitFor(() => expect(asked).toEqual(['e1/giveaways', 'e2/office']))
    expect(screen.getByText('EBR Office Supplies · Maria Cruz')).toBeInTheDocument()
  })
})
