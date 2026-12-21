import { useEffect, useId, useRef, useState } from 'react'
import { items as itemsApi } from '../../api/endpoints'
import type { Item } from '../../api/types'
import { useClickOutside } from '../../hooks/useClickOutside'
import { formatNumber } from '../../utils/format'
import './ItemPicker.css'

// Search box that finds an item by name, ID, type or box, and hands back the one picked.
// showStock: list how many are in stock, and grey out items with none.
interface ItemPickerProps {
  label?: string
  onPick: (item: Item) => void
  showStock?: boolean
  // Items already on the form, left out of the results.
  exclude?: string[]
  autoFocus?: boolean
}

export default function ItemPicker({ label = 'Add an item', onPick, showStock = false, exclude = [], autoFocus }: ItemPickerProps) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<Item[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [active, setActive] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  useClickOutside(ref, isOpen, () => setIsOpen(false))

  // Low in a panel, the results would open below the visible part: scroll to them.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (isOpen) listRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [isOpen, results])

  useEffect(() => {
    const search = text.trim()
    if (!search) return
    let stale = false
    // Waits for a pause in typing before searching.
    const timer = setTimeout(() => {
      itemsApi.list({ search, limit: 12, sort: 'name' }).then((page) => {
        if (stale) return
        setResults(page.rows.filter((item) => !exclude.includes(item._id)))
        setActive(0)
        setIsOpen(true)
      })
    }, 200)
    return () => {
      stale = true
      clearTimeout(timer)
    }
    // exclude is a new list every render; its contents only matter when the text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const canPick = (item: Item) => !showStock || item.balance > 0

  function pick(item: Item) {
    if (!canPick(item)) return
    onPick(item)
    setText('')
    setResults([])
    setIsOpen(false)
  }

  return (
    <div className="item-picker field" ref={ref}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field-input"
        placeholder="Type a name, item ID or box number"
        autoComplete="off"
        autoFocus={autoFocus}
        value={text}
        role="combobox"
        aria-expanded={isOpen}
        aria-controls={`${id}-list`}
        onChange={(e) => {
          setText(e.target.value)
          if (!e.target.value.trim()) {
            setResults([])
            setIsOpen(false)
          }
        }}
        onFocus={() => results.length && setIsOpen(true)}
        onKeyDown={(e) => {
          if (!isOpen || !results.length) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(results[active])
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            setIsOpen(false)
          }
        }}
      />
      {isOpen && (
        <ul ref={listRef} id={`${id}-list`} className="item-picker-list" role="listbox">
          {results.length === 0 && <li className="item-picker-empty">No items match.</li>}
          {results.map((item, i) => (
            <li
              key={item._id}
              role="option"
              aria-selected={i === active}
              aria-disabled={!canPick(item)}
              className={`item-picker-option ${i === active ? 'is-active' : ''} ${canPick(item) ? '' : 'is-disabled'}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(item)}
            >
              <span className="item-picker-name">{item.name}</span>
              <span className="item-picker-meta">
                {item.itemId} · {item.typeDesign || '—'} · Box {item.boxNo || '—'}
                {showStock && <strong> · {formatNumber(item.balance)} in stock</strong>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
