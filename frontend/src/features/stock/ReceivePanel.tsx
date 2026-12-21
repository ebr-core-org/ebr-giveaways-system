import { useState, type FormEvent } from 'react'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import ItemAdder from '../../components/ui/ItemAdder'
import { stock } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Item, ItemRef } from '../../api/types'
import { todayInputValue } from '../../utils/format'

interface Line {
  item: ItemRef
  quantity: string
}

// Stock that came in: one or more items under one date, source and BRR no., saved together as IN
// entries.
export default function ReceivePanel({ initialItem, onClose, onSaved }: { initialItem?: Item; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(todayInputValue())
  const [source, setSource] = useState('')
  const [refNo, setRefNo] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>(initialItem ? [{ item: initialItem, quantity: '' }] : [])
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!lines.length) return setError('Add at least one item')
    if (lines.some((l) => !(Number(l.quantity) >= 1))) return setError('Enter a quantity of at least 1 on every line')
    setIsSaving(true)
    setError('')
    try {
      await stock.receive({ date, source, refNo, notes, lines: lines.map((l) => ({ item: l.item._id, quantity: Number(l.quantity) })) })
      onSaved()
      if (initialItem) return
      setDone(`Received ${lines.length} ${lines.length === 1 ? 'item' : 'items'}.`)
      setLines([])
      setNotes('')
      setRefNo('')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title="Receive stock"
      subtitle="Stock that came in. Add every item that came with the same BRR."
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {done ? 'Close' : 'Cancel'}
          </Button>
          <Button type="submit" isLoading={isSaving} disabled={!lines.length}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        {done && <p className="alert alert-success">{done}</p>}
        <div className="form-row">
          <TextField label="Date received" type="date" max={todayInputValue()} value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label="From" value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Goodyear" maxLength={120} />
        </div>
        <TextField label="BRR no." value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Optional, e.g. BRR#46980" maxLength={40} />
        <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        <div className="lines">
          {lines.map((line, i) => (
            <div className="line" key={line.item._id}>
              <div className="line-name">
                <span>{line.item.name}</span>
                <span className="small muted">
                  {line.item.itemId} · Box {line.item.boxNo || '—'}
                </span>
              </div>
              <input
                className="field-input"
                type="number"
                min={1}
                aria-label={`Quantity of ${line.item.name}`}
                autoFocus={i === lines.length - 1}
                value={line.quantity}
                onChange={(e) => setLines((all) => all.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)))}
              />
              <Button variant="ghost" size="sm" aria-label={`Remove ${line.item.name}`} onClick={() => setLines((all) => all.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          ))}
        </div>
        <ItemAdder
          autoFocus={!done}
          added={lines.map((l) => l.item._id)}
          onPick={(item) => {
            setLines((all) => [...all, { item, quantity: '' }])
            setDone('')
          }}
        />
      </div>
    </SidePanel>
  )
}
