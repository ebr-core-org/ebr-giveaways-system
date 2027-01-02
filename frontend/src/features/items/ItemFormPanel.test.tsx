import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Section } from '../../api/types'
import { SectionContext } from '../section/SectionContext'
import ItemFormPanel from './ItemFormPanel'

describe('ItemFormPanel', () => {
  it.each<[Section, string]>([
    ['giveaways', 'GA-00012'],
    ['office', 'OS-00012'],
    ['batteries', 'SB-00012'],
  ])('shows the kind of item ID a new item gets in %s', (section, id) => {
    render(
      <SectionContext.Provider value={{ section, ownerId: 'e1', stockName: 'Stock', owners: [], canEdit: true, setScope: vi.fn(), reloadOwners: vi.fn() }}>
        <ItemFormPanel types={[]} boxes={[]} onClose={vi.fn()} onSaved={vi.fn()} />
      </SectionContext.Provider>,
    )
    expect(screen.getByText(`It gets an item ID such as ${id}.`)).toBeInTheDocument()
  })
})
