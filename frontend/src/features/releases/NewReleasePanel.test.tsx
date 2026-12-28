import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import type { Item } from '../../api/types'
import { SectionContext } from '../section/SectionContext'
import NewReleasePanel from './NewReleasePanel'

const item = (id: string, name: string) => ({ _id: id, itemId: `GA-${id}`, name, typeDesign: 'CAP', boxNo: '29', balance: 10 }) as Item

describe('NewReleasePanel', () => {
  it('releases several items together, with who approved it', async () => {
    let sent: unknown
    server.use(
      http.get('/api/items', () => HttpResponse.json({ items: [item('1', 'GY Cap Blue'), item('2', 'GY Mug White')], page: 1, limit: 12, total: 2, totalPages: 1 })),
      http.post('/api/releases', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ release: { _id: 'r1' } }, { status: 201 })
      }),
    )
    const onSaved = vi.fn()
    render(
      <SectionContext.Provider value={{ section: 'giveaways', ownerId: 'e1', stockName: 'Giveaways', owners: [], canEdit: true, setScope: vi.fn(), reloadOwners: vi.fn() }}>
        <NewReleasePanel onClose={vi.fn()} onSaved={onSaved} />
      </SectionContext.Provider>,
    )
    await userEvent.type(screen.getByLabelText(/Recipient/), 'Laila Tutor')
    await userEvent.selectOptions(screen.getByLabelText(/Reason/), 'Customer promo')
    await userEvent.type(screen.getByRole('combobox', { name: 'Add an item' }), 'gy')
    await userEvent.click(await screen.findByRole('option', { name: /GY Cap Blue/ }))
    await userEvent.click(screen.getByRole('button', { name: '+ Add another item' }))
    await userEvent.type(screen.getByRole('combobox', { name: 'Add another item' }), 'gy')
    await userEvent.click(await screen.findByRole('option', { name: /GY Mug White/ }))

    await userEvent.click(screen.getByRole('button', { name: 'Release' }))
    expect(await screen.findByText('Enter who approved the release')).toBeInTheDocument()
    expect(sent).toBeUndefined()

    await userEvent.type(screen.getByLabelText(/Approved by/), 'Sir EBR')
    await userEvent.click(screen.getByRole('button', { name: 'Release' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sent).toMatchObject({ approvedBy: 'Sir EBR', lines: [{ item: '1', quantity: 1 }, { item: '2', quantity: 1 }] })
  })

  it('offers the reasons of the section that is open', () => {
    render(
      <SectionContext.Provider value={{ section: 'batteries', ownerId: 'e1', stockName: 'Service Batteries', owners: [], canEdit: true, setScope: vi.fn(), reloadOwners: vi.fn() }}>
        <NewReleasePanel onClose={vi.fn()} onSaved={vi.fn()} />
      </SectionContext.Provider>,
    )
    const reasons = within(screen.getByLabelText(/Reason/)).getAllByRole('option').map((o) => o.textContent)
    expect(reasons).toEqual(['Pick a reason', 'Borrowed', 'Customer vehicle', 'Company vehicle', 'Replacement', 'Other'])
  })
})
