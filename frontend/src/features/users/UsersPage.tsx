import { useState, type FormEvent } from 'react'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { SelectField } from '../../components/ui/Fields'
import SidePanel from '../../components/ui/SidePanel'
import { users as usersApi } from '../../api/endpoints'
import { getErrorMessage } from '../../api/client'
import type { Role, Section, User } from '../../api/types'
import { useQuery } from '../../hooks/useQuery'
import { useAuth } from '../auth/useAuth'
import { ROLE_LABELS } from '../../utils/roles'
import { SECTIONS, sectionLabel } from '../../utils/sections'
import { formatDate, isLockedNow } from '../../utils/format'

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))
const MIN_PASSWORD = 8

// The manager's list of accounts, separate from the inventory system's. Each encoder works in one
// section; the manager sees them all.
export default function UsersPage() {
  const list = useQuery(usersApi.list, [])
  const [panel, setPanel] = useState<{ kind: 'new' } | { kind: 'edit'; user: User } | null>(null)

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Users</h1>
            <p>Who can sign in, and which section each encoder works in. These accounts are separate from the inventory system.</p>
          </div>
          <div className="page-actions">
            <Button onClick={() => setPanel({ kind: 'new' })}>Add user</Button>
          </div>
        </header>
        {list.error && <p className="alert">{list.error}</p>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Section</th>
                <th>Status</th>
                <th>Last login</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.map((u) => (
                <tr key={u._id} className="is-clickable" onClick={() => setPanel({ kind: 'edit', user: u })}>
                  <td>
                    <button type="button" className="link-button" onClick={() => setPanel({ kind: 'edit', user: u })}>
                      {u.name}
                    </button>
                  </td>
                  <td>{u.userId}</td>
                  <td>{ROLE_LABELS[u.role] ?? u.role}</td>
                  <td>{u.role === 'admin' ? <span className="muted">All sections</span> : sectionLabel(u.section ?? 'giveaways')}</td>
                  <td>{!u.isActive ? <span className="text-danger">Disabled</span> : isLockedNow(u.lockedUntil) ? <span className="text-warning">Locked out</span> : 'Active'}</td>
                  <td className="muted">{u.lastLoginAt ? formatDate(u.lastLoginAt) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {panel?.kind === 'new' && (
        <NewUserPanel
          onClose={() => setPanel(null)}
          onSaved={() => {
            setPanel(null)
            list.reload()
          }}
        />
      )}
      {panel?.kind === 'edit' && (
        <EditUserPanel
          key={panel.user._id}
          user={panel.user}
          onClose={() => setPanel(null)}
          onSaved={() => {
            setPanel(null)
            list.reload()
          }}
        />
      )}
    </div>
  )
}

function NewUserPanel({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [userId, setUserId] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('encoder')
  const [section, setSection] = useState<Section>('giveaways')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!userId.trim() || !name.trim()) return setError('Enter a username and name')
    if (password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`)
    setIsSaving(true)
    setError('')
    try {
      await usersApi.create({ userId, name, password, role, section })
      onSaved()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title="Add user"
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Add user
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        <TextField label="Name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <TextField label="Username" required value={userId} onChange={(e) => setUserId(e.target.value)} hint="3 to 16 characters, used to sign in" maxLength={16} />
        <TextField label="Password" required type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint={`At least ${MIN_PASSWORD} characters`} />
        <SelectField label="Role" options={ROLE_OPTIONS} value={role} onChange={(e) => setRole(e.target.value as Role)} hint="Encoders file release requests; the manager approves them." />
        {role === 'encoder' && <SelectField label="Section" options={SECTIONS} value={section} onChange={(e) => setSection(e.target.value as Section)} hint="The only section this encoder sees and works in." />}
      </div>
    </SidePanel>
  )
}

function EditUserPanel({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const { user: me } = useAuth()
  const isSelf = me!._id === user._id
  const [name, setName] = useState(user.name)
  const [role, setRole] = useState<Role>(user.role)
  const [section, setSection] = useState<Section>(user.section ?? 'giveaways')
  const [isActive, setIsActive] = useState(user.isActive)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (password && password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`)
    setIsSaving(true)
    setError('')
    try {
      await usersApi.update(user._id, { name, role, isActive, ...(role === 'encoder' && { section }) })
      if (password) await usersApi.resetPassword(user._id, password)
      if (isLockedNow(user.lockedUntil)) await usersApi.unlock(user._id)
      onSaved()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title={user.name}
      subtitle={user.userId}
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {error && <p className="alert">{error}</p>}
        {isLockedNow(user.lockedUntil) && <p className="alert">Locked out after wrong passwords. Saving unlocks the account.</p>}
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <SelectField label="Role" options={ROLE_OPTIONS} value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)} hint={isSelf ? "You can't change your own role." : undefined} />
        {role === 'encoder' && <SelectField label="Section" options={SECTIONS} value={section} onChange={(e) => setSection(e.target.value as Section)} hint="The only section this encoder sees and works in." />}
        <label className="checkbox">
          <input type="checkbox" checked={isActive} disabled={isSelf} onChange={(e) => setIsActive(e.target.checked)} />
          Can sign in
        </label>
        <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Leave empty to keep the current password" />
      </div>
    </SidePanel>
  )
}
