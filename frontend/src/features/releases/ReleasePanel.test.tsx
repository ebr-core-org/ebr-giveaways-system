import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import type { Release } from '../../api/types'
import { SectionContext } from '../section/SectionContext'
import ReleasePanel from './ReleasePanel'

const released: Release = {
  _id: 'r1',
  releaseNo: 'REL-00001',
  status: 'released',
  lines: [{ item: { _id: 'i1', itemId: 'GA-00001', name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '29', balance: 10 }, quantity: 2 }],
  recipient: "Ma'am Manel",
  refNo: 'DR#53222',
  requestedBy: '',
  approvedBy: 'Sir EBR',
  reason: 'Customer promo',
  notes: '',
  date: '2026-12-15T00:00:00.000Z',
  createdBy: { _id: 'e1', name: 'Encoder' },
  createdAt: '2026-12-15T02:00:00.000Z',
  voidNote: '',
}

describe('ReleasePanel', () => {
  it('voids a release, once a reason is given', async () => {
    const onChanged = vi.fn()
    let sent: unknown
    server.use(
      http.get('/api/releases/r1', () => HttpResponse.json({ release: released })),
      http.post('/api/releases/r1/void', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ release: { ...released, status: 'voided', voidNote: 'Wrong item', voidedBy: { _id: 'e1', name: 'Encoder' }, voidedAt: '2026-12-15T03:00:00.000Z' } })
      }),
    )
    renderPanel({ onChanged })
    await userEvent.click(await screen.findByRole('button', { name: 'Void release' }))
    await userEvent.click(dialogButton('Void'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Say why')
    expect(sent).toBeUndefined()

    await userEvent.type(screen.getByLabelText('Why'), 'Wrong item')
    await userEvent.click(dialogButton('Void'))
    expect(await screen.findByText('Voided')).toBeInTheDocument()
    expect(sent).toEqual({ note: 'Wrong item' })
    expect(onChanged).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Void release' })).not.toBeInTheDocument()
  })

  it("only shows the release in someone else's stock", async () => {
    server.use(http.get('/api/releases/r1', () => HttpResponse.json({ release: released })))
    renderPanel({ canEdit: false })
    expect(await screen.findByText('GY Cap Blue')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void release' })).not.toBeInTheDocument()
  })
})

function renderPanel({ canEdit = true, onChanged = vi.fn() }) {
  render(
    <SectionContext.Provider value={{ section: 'giveaways', ownerId: 'e1', stockName: 'Giveaways', owners: [], canEdit, setScope: vi.fn(), reloadOwners: vi.fn() }}>
      <MemoryRouter>
        <ReleasePanel id="r1" onClose={vi.fn()} onChanged={onChanged} />
      </MemoryRouter>
    </SectionContext.Provider>,
  )
}

// The confirm button inside the open dialog (the panel has a button with the same name).
function dialogButton(name: string) {
  const dialog = document.querySelector('dialog[open]') as HTMLElement
  return [...dialog.querySelectorAll('button')].find((b) => b.textContent === name)!
}
