import { useState, type FormEvent } from 'react'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { TextAreaField } from '../../components/ui/Fields'
import { items as itemsApi } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Item } from '../../api/types'
import { useAuth } from '../auth/useAuth'
import { useSection } from '../section/useSection'
import { todayInputValue } from '../../utils/format'

// Add an item (with optional opening stock), or edit one (item given).
interface ItemFormPanelProps {
  item?: Item
  types: string[]
  boxes: string[]
  onClose: () => void
  onSaved: (item: Item) => void
}

export default function ItemFormPanel({ item, types, boxes, onClose, onSaved }: ItemFormPanelProps) {
  const { user } = useAuth()
  const { section } = useSection()
  const isAdmin = user!.role === 'admin'
  const [name, setName] = useState(item?.name ?? '')
  const [typeDesign, setTypeDesign] = useState(item?.typeDesign ?? '')
  const [boxNo, setBoxNo] = useState(item?.boxNo ?? '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [threshold, setThreshold] = useState(item?.lowStockThreshold == null ? '' : String(item.lowStockThreshold))
  const [opening, setOpening] = useState('')
  const [date, setDate] = useState(todayInputValue())
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter the item name')
    setIsSaving(true)
    setError('')
    const fields = {
      name,
      typeDesign,
      boxNo,
      notes,
      ...(isAdmin && { lowStockThreshold: threshold === '' ? null : Number(threshold) }),
    }
    try {
      const saved = item
        ? await itemsApi.update(item._id, fields)
        : await itemsApi.create({ ...fields, openingQuantity: opening === '' ? '' : Number(opening), date, source: source || 'Opening stock' })
      onSaved(saved)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title={item ? 'Edit item' : 'Add item'}
      subtitle={item ? item.itemId : `It gets an item ID such as ${section === 'office' ? 'OS' : 'GA'}-00012.`}
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            {item ? 'Save changes' : 'Add item'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        <TextField label="Name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. GY Totebag White" maxLength={120} />
        <div className="form-row">
          <TextField label="Type / design" list="item-types" value={typeDesign} onChange={(e) => setTypeDesign(e.target.value)} placeholder="e.g. CAP" maxLength={60} />
          <TextField label="Box / plastic no." list="item-boxes" value={boxNo} onChange={(e) => setBoxNo(e.target.value)} placeholder="e.g. 47" maxLength={30} />
        </div>
        <datalist id="item-types">
          {types.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <datalist id="item-boxes">
          {boxes.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        <TextAreaField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        {isAdmin && (
          <TextField
            label="Low stock alert"
            type="number"
            min={0}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            hint="Shown on the dashboard when this many or fewer are available. Leave empty for no alert."
          />
        )}
        {!item && (
          <>
            <h3 className="section-title">Opening stock (optional)</h3>
            <div className="form-row">
              <TextField label="Quantity on hand" type="number" min={0} value={opening} onChange={(e) => setOpening(e.target.value)} />
              <TextField label="As of" type="date" max={todayInputValue()} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <TextField label="From" value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Goodyear promo kit" maxLength={120} />
          </>
        )}
      </div>
    </SidePanel>
  )
}
