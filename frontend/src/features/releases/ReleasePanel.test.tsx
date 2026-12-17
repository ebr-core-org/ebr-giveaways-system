import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { AuthContext } from '../auth/AuthContext'
import type { Release, User } from '../../api/types'
import ReleasePanel from './ReleasePanel'

const manager: User = { _id: 'm1', userId: 'manager', name: 'Manager', role: 'admin', isActive: true }
const encoder: User = { _id: 'e1', userId: 'enc', name: 'Encoder', role: 'encoder', isActive: true }

const pending: Release = {
  _id: 'r1',
  releaseNo: 'REL-00001',
  status: 'pending',
  lines: [{ item: { _id: 'i1', itemId: 'GA-00001', name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '29', balance: 10 }, quantity: 2 }],
  recipient: "Ma'am Manel",
  refNo: 'DR#53222',
  requestedBy: '',
  reason: 'Customer promo',
  notes: '',
  date: '2026-12-15T00:00:00.000Z',
  createdBy: { _id: 'e1', name: 'Encoder' },
  createdAt: '2026-12-15T02:00:00.000Z',
  selfApproved: false,
  decisionNote: '',
}

function renderAs(user: User, onChanged = vi.fn()) {
  render(
    <AuthContext.Provider value={{ user, isLoading: false, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter>
        <ReleasePanel id="r1" onClose={vi.fn()} onChanged={onChanged} />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  return onChanged
}

describe('ReleasePanel', () => {
  it('lets the manager approve a pending request', async () => {
    let approved = false
    server.use(
      http.get('/api/releases/r1', () => HttpResponse.json({ release: approved ? { ...pending, status: 'approved' } : pending })),
      http.post('/api/releases/r1/approve', () => {
        approved = true
        return HttpResponse.json({ release: { ...pending, status: 'approved', decidedBy: { _id: 'm1', name: 'Manager' }, decidedAt: '2026-12-15T03:00:00.000Z' } })
      }),
    )
    const onChanged = renderAs(manager)
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await userEvent.click(dialogButton('Approve'))
    expect(await screen.findByText('Released')).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
  })

  it('needs a reason to reject', async () => {
    server.use(http.get('/api/releases/r1', () => HttpResponse.json({ release: pending })))
    renderAs(manager)
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    await userEvent.click(dialogButton('Reject'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Say why')
  })

  it("an encoder can cancel their own request but can't approve it", async () => {
    server.use(http.get('/api/releases/r1', () => HttpResponse.json({ release: pending })))
    renderAs(encoder)
    expect(await screen.findByRole('button', { name: 'Cancel request' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })
})

// The confirm button inside the open dialog (the panel has a button with the same name).
function dialogButton(name: string) {
  const dialog = document.querySelector('dialog[open]') as HTMLElement
  return [...dialog.querySelectorAll('button')].find((b) => b.textContent === name)!
}
