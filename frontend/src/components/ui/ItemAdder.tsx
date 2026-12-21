import { useState } from 'react'
import type { Item } from '../../api/types'
import Button from './Button'
import ItemPicker from './ItemPicker'

// The most items one form takes. Keep in step with the backend: RECEIVE_LINE_LIMIT
// (controllers/stock.controller.ts) and LINE_LIMIT (models/Release.ts).
const MAX_ITEMS = 30

interface ItemAdderProps {
  // IDs of the items already on the form.
  added: string[]
  onPick: (item: Item) => void
  showStock?: boolean
  // Focus the search for the first item. (The search for another one always takes the focus.)
  autoFocus?: boolean
}

// Goes under a form's list of items: the search box for the first one, then an "Add another item"
// button that brings the search back.
export default function ItemAdder({ added, onPick, showStock, autoFocus }: ItemAdderProps) {
  const [isAdding, setIsAdding] = useState(false)
  const isFirst = added.length === 0

  if (!isFirst && !isAdding) {
    if (added.length >= MAX_ITEMS) return null
    return (
      <Button variant="secondary" block onClick={() => setIsAdding(true)}>
        + Add another item
      </Button>
    )
  }
  return (
    <ItemPicker
      label={isFirst ? 'Add an item' : 'Add another item'}
      autoFocus={isFirst ? autoFocus : true}
      showStock={showStock}
      exclude={added}
      onPick={(item) => {
        setIsAdding(false)
        onPick(item)
      }}
    />
  )
}
