import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import type { Item } from '../../api/types'
import ReceivePanel from './ReceivePanel'

const item = (id: string, name: string) => ({ _id: id, itemId: `GA-${id}`, name, typeDesign: 'CAP', boxNo: '29', balance: 0 }) as Item
const cap = item('1', 'GY Cap Blue')
const mug = item('2', 'GY Mug White')

describe('ReceivePanel', () => {
  it('receives several items under one BRR number', async () => {
    let sent: { refNo: string; lines: unknown[] } | undefined
    server.use(
      http.get('/api/items', () => HttpResponse.json({ items: [cap, mug], page: 1, limit: 12, total: 2, totalPages: 1 })),
      http.post('/api/stock/receive', async ({ request }) => {
        sent = (await request.json()) as typeof sent
        return HttpResponse.json({ entries: [] }, { status: 201 })
      }),
    )
    const onSaved = vi.fn()
    render(<ReceivePanel onClose={vi.fn()} onSaved={onSaved} />)
    await userEvent.type(screen.getByLabelText('BRR no.'), 'BRR#46980')
    // No items yet: the search is there, and nothing to add another to.
    expect(screen.queryByRole('button', { name: '+ Add another item' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByRole('combobox', { name: 'Add an item' }), 'gy')
    await userEvent.click(await screen.findByRole('option', { name: /GY Cap Blue/ }))
    await userEvent.type(screen.getByLabelText('Quantity of GY Cap Blue'), '5')

    await userEvent.click(screen.getByRole('button', { name: '+ Add another item' }))
    const search = screen.getByRole('combobox', { name: 'Add another item' })
    expect(search).toHaveFocus()
    await userEvent.type(search, 'gy')
    await userEvent.click(await screen.findByRole('option', { name: /GY Mug White/ }))
    // An item already on the form isn't offered again.
    expect(screen.getAllByText('GY Cap Blue')).toHaveLength(1)
    await userEvent.type(screen.getByLabelText('Quantity of GY Mug White'), '3')

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Received 2 items.')).toBeInTheDocument()
    expect(sent).toMatchObject({ refNo: 'BRR#46980', lines: [{ item: '1', quantity: 5 }, { item: '2', quantity: 3 }] })
    expect(onSaved).toHaveBeenCalled()
  })

  it('can add more items when opened from one item', async () => {
    render(<ReceivePanel initialItem={cap} onClose={vi.fn()} onSaved={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: '+ Add another item' }))
    expect(screen.getByRole('combobox', { name: 'Add another item' })).toHaveFocus()
  })
})
