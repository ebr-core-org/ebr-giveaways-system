import { useState, type FormEvent } from 'react'
import SidePanel from '../../components/ui/SidePanel'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { SelectField, TextAreaField } from '../../components/ui/Fields'
import { releases, type ReleaseDetails } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Release } from '../../api/types'
import { useSection } from '../section/useSection'
import { REASONS } from '../../utils/releases'

// Corrects the details of a saved release. The items, quantities and date can't be edited:
// those are stock movements, so the release is voided and recorded again.
export default function EditReleasePanel({ release, onClose, onSaved }: { release: Release; onClose: () => void; onSaved: (release: Release) => void }) {
  const { section } = useSection()
  const [recipient, setRecipient] = useState(release.recipient)
  const [refNo, setRefNo] = useState(release.refNo)
  const [requestedBy, setRequestedBy] = useState(release.requestedBy)
  const [approvedBy, setApprovedBy] = useState(release.approvedBy)
  const [reason, setReason] = useState(release.reason)
  const [notes, setNotes] = useState(release.notes)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  // A release moved from another section can have a reason this one doesn't offer.
  const reasons = REASONS[section].includes(release.reason) ? REASONS[section] : [release.reason, ...REASONS[section]]
  // Imported releases have no approver, and may stay that way.
  const needsApprover = !!release.approvedBy

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!recipient.trim()) return setError('Enter who receives the items')
    if (needsApprover && !approvedBy.trim()) return setError('Enter who approved the release')
    // Only what was changed here, so a correction someone else saved meanwhile isn't undone.
    const fields: ReleaseDetails = { recipient, refNo, requestedBy, approvedBy, reason, notes }
    const changed = Object.fromEntries(Object.entries(fields).filter(([field, value]) => value !== release[field as keyof ReleaseDetails]))
    if (!Object.keys(changed).length) return onClose()
    setIsSaving(true)
    setError('')
    try {
      onSaved(await releases.update(release._id, changed))
    } catch (err) {
      setError(getErrorMessage(err))
      setIsSaving(false)
    }
  }

  // Closing wouldn't stop a save under way, so the form stays open until it's done.
  const close = () => {
    if (!isSaving) onClose()
  }

  return (
    <SidePanel
      title="Edit details"
      subtitle={release.releaseNo}
      onClose={close}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        <TextField label="Recipient" required autoFocus value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={120} />
        <SelectField label="Reason" required options={reasons} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="form-row">
          <TextField label="DR / OR no." value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="e.g. DR#53222" maxLength={40} />
          <TextField label="Requested by" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} placeholder="e.g. Salesman Ryan" maxLength={80} />
        </div>
        <TextField label="Approved by" required={needsApprover} value={approvedBy} onChange={(e) => setApprovedBy(e.target.value)} maxLength={80} />
        <TextAreaField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        <p className="small muted">Wrong items, quantities or date? Void this release and record it again.</p>
      </div>
    </SidePanel>
  )
}
