import { useEffect, useState, type FormEvent } from 'react'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { SelectField, TextAreaField } from '../../components/ui/Fields'
import ItemPicker from '../../components/ui/ItemPicker'
import { items as itemsApi, releases } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Item, Release } from '../../api/types'
import { useAuth } from '../auth/useAuth'
import { REASONS } from '../../utils/releases'
import { formatNumber, todayInputValue } from '../../utils/format'

interface Line {
  item: Item
  quantity: string
}

// A release request (encoder) or a release (manager, who can also send it for approval first).
export default function NewReleasePanel({ itemId, onClose, onSaved }: { itemId?: string; onClose: () => void; onSaved: (release: Release) => void }) {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
  const [date, setDate] = useState(todayInputValue())
  const [recipient, setRecipient] = useState('')
  const [refNo, setRefNo] = useState('')
  const [requestedBy, setRequestedBy] = useState('')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [approveNow, setApproveNow] = useState(isAdmin)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  // Opened from an item ("Release this item"): start with it.
  useEffect(() => {
    if (!itemId) return
    itemsApi.get(itemId).then(({ item }) => setLines((all) => (all.length ? all : [{ item, quantity: '1' }])))
  }, [itemId])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!recipient.trim()) return setError('Enter who receives the giveaway')
    if (!reason) return setError('Pick a reason')
    if (!lines.length) return setError('Add at least one item')
    const bad = lines.find((l) => !(Number(l.quantity) >= 1) || Number(l.quantity) > l.item.available)
    if (bad) return setError(`${bad.item.name}: enter 1 to ${formatNumber(bad.item.available)}`)
    setIsSaving(true)
    setError('')
    try {
      const release = await releases.create({
        date,
        recipient,
        refNo,
        requestedBy,
        reason,
        notes,
        lines: lines.map((l) => ({ item: l.item._id, quantity: Number(l.quantity) })),
        ...(isAdmin && { approveNow }),
      })
      onSaved(release)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title={isAdmin ? 'New release' : 'New release request'}
      subtitle={isAdmin ? undefined : 'The items are held for you until the manager approves or rejects the request.'}
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            {isAdmin && approveNow ? 'Release now' : 'Send for approval'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        <TextField label="Recipient" required autoFocus={!itemId} value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Who receives it" maxLength={120} />
        <div className="form-row">
          <SelectField label="Reason" required placeholder="Pick a reason" options={REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
          <TextField label="Release date" type="date" max={todayInputValue()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="form-row">
          <TextField label="DR / OR no." value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="e.g. DR#53222" maxLength={40} />
          <TextField label="Requested by" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} placeholder="e.g. Salesman Ryan" maxLength={80} />
        </div>
        <TextAreaField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />

        <ItemPicker showAvailable exclude={lines.map((l) => l.item._id)} onPick={(item) => setLines((all) => [...all, { item, quantity: '1' }])} />
        <div className="lines">
          {lines.map((line, i) => (
            <div className="line" key={line.item._id}>
              <div className="line-name">
                <span>{line.item.name}</span>
                <span className="small muted">
                  {formatNumber(line.item.available)} available · Box {line.item.boxNo || '—'}
                </span>
              </div>
              <input
                className="field-input"
                type="number"
                min={1}
                max={line.item.available}
                aria-label={`Quantity of ${line.item.name}`}
                value={line.quantity}
                onChange={(e) => setLines((all) => all.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)))}
              />
              <Button variant="ghost" size="sm" aria-label={`Remove ${line.item.name}`} onClick={() => setLines((all) => all.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          ))}
        </div>

        {isAdmin && (
          <label className="checkbox">
            <input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} />
            Release now (I approve it myself)
          </label>
        )}
      </div>
    </SidePanel>
  )
}
