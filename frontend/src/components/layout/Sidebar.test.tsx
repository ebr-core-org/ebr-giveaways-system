import { render, screen, waitFor, within } from '@testing-library/react'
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

const admin: User = { _id: 'a1', userId: 'admin', name: 'Admin', role: 'admin', sections: ['giveaways'], isActive: true }
const cedav: User = { _id: 'e1', userId: 'cedav', name: 'Cedav Caryl', role: 'encoder', sections: ['giveaways'], isActive: true }
const maria: User = { _id: 'e2', userId: 'maria', name: 'Maria Cruz', role: 'encoder', sections: ['giveaways', 'office', 'batteries'], isActive: true }
const owners: Owner[] = [
  { ...cedav, stockNames: { giveaways: 'Giveaways (Conference Room)', office: 'Office Supplies (Cedav Caryl)', batteries: 'Service Batteries (Cedav Caryl)' } },
  { ...maria, stockNames: { giveaways: 'Giveaways (Office)', office: 'Office Supplies', batteries: 'Service Batteries' } },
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
    http.get('/api/items', ({ request }) => {
      asked.push(`${request.headers.get('X-Owner')}/${request.headers.get('X-Section')}`)
      return HttpResponse.json({ items: [], page: 1, limit: 50, total: 0, totalPages: 1 })
    }),
  )
})

describe('switching stock in the sidebar', () => {
  it("starts an encoder on their own stock, and opens others' view only", async () => {
    // Left on this PC by the admin, and a section Cedav doesn't keep.
    localStorage.setItem('ebr.giveaways.owner', 'e2')
    localStorage.setItem('ebr.giveaways.section', 'office')
    renderAs(cedav)
    await waitFor(() => expect(asked).toEqual(['e1/giveaways']))
    expect(screen.queryByText('View only')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Stock: Giveaways (Conference Room)' }))
    // By place, without the keepers' names, and only the sections each keeps.
    const menu = screen.getByRole('menu', { name: 'Stock' })
    expect(within(menu).getAllByRole('menuitemradio').map((o) => o.querySelector('.cost-center-option-label')!.textContent)).toEqual([
      'Giveaways (Conference Room)',
      'Giveaways (Office)',
      'Office Supplies',
      'Service Batteries',
    ])
    expect(within(screen.getByRole('complementary')).queryByText(/Cedav|Maria/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Office Supplies' }))
    await waitFor(() => expect(asked).toEqual(['e1/giveaways', 'e2/office']))
    expect(screen.getByText('EBR Office Supplies')).toBeInTheDocument()
    expect(screen.getByText('View only')).toBeInTheDocument()
  })

  it('lets an encoder who keeps several switch between their own, with changes allowed', async () => {
    renderAs(maria)
    await waitFor(() => expect(asked).toEqual(['e2/giveaways']))
    await userEvent.click(screen.getByRole('button', { name: 'Stock: Giveaways (Office)' }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Office Supplies' }))
    await waitFor(() => expect(asked).toEqual(['e2/giveaways', 'e2/office']))
    await userEvent.click(screen.getByRole('button', { name: 'Stock: Office Supplies' }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Service Batteries' }))
    await waitFor(() => expect(asked).toEqual(['e2/giveaways', 'e2/office', 'e2/batteries']))
    expect(screen.getByText('EBR Service Batteries')).toBeInTheDocument()
    expect(screen.queryByText('View only')).not.toBeInTheDocument()
  })

  it("lets the admin open any user's stock", async () => {
    renderAs(admin)
    // Starts on the first encoder, never on nobody's or the wrong person's.
    await waitFor(() => expect(asked).toEqual(['e1/giveaways']))
    const trigger = screen.getByRole('button', { name: 'Stock: Giveaways (Conference Room)' })
    await userEvent.click(trigger)
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4)
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Office Supplies' }))
    await waitFor(() => expect(asked).toEqual(['e1/giveaways', 'e2/office']))
    expect(screen.getByText('EBR Office Supplies')).toBeInTheDocument()
    expect(screen.queryByText('View only')).not.toBeInTheDocument()
  })
})
