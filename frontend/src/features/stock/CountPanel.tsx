import { useState, type FormEvent } from 'react'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { stock } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Item } from '../../api/types'
import { formatNumber, todayInputValue } from '../../utils/format'

// A physical count: the balance on that day becomes what was counted.
export default function CountPanel({ item, onClose, onSaved }: { item: Item; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(todayInputValue())
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (counted === '' || !(Number(counted) >= 0)) return setError('Enter the number counted (0 or more)')
    setIsSaving(true)
    setError('')
    try {
      await stock.count({ item: item._id, date, countedQuantity: Number(counted), notes })
      onSaved()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  const diff = counted === '' ? null : Number(counted) - item.balance
  return (
    <SidePanel
      title="Count stock"
      subtitle={`${item.name} · ${item.itemId}`}
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Save count
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        <p className="muted">
          The system shows <strong>{formatNumber(item.balance)}</strong> on hand. Enter what is actually in Box {item.boxNo || '—'}.
        </p>
        <div className="form-row">
          <TextField label="Counted" type="number" min={0} autoFocus value={counted} onChange={(e) => setCounted(e.target.value)} />
          <TextField label="Date counted" type="date" max={todayInputValue()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {diff !== null && diff !== 0 && date === todayInputValue() && (
          <p className="small">
            This changes the balance by <strong>{diff > 0 ? `+${diff}` : diff}</strong>.
          </p>
        )}
        <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 2 found damaged" maxLength={300} />
      </div>
    </SidePanel>
  )
}
