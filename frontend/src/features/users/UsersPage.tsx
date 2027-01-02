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
import { DEFAULT_SECTIONS, SECTIONS, sectionLabel } from '../../utils/sections'
import { useSection } from '../section/useSection'
import { formatMomentDate, isLockedNow } from '../../utils/format'

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))
const MIN_PASSWORD = 8

// The admin's list of accounts, separate from the inventory system's. Each encoder
// keeps their own stock, in the sections picked here.
export default function UsersPage() {
  const list = useQuery(usersApi.list, [])
  const { reloadOwners } = useSection()
  const [panel, setPanel] = useState<{ kind: 'new' } | { kind: 'edit'; user: User } | null>(null)

  return (
    <div className="page">
      <div className="page-main">
        <header className="page-header">
          <div>
            <h1>Users</h1>
            <p>Who can sign in. Each user keeps their own stock; others can only view it. These accounts are separate from the inventory system.</p>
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
                <th>Keeps stock in</th>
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
                  <td>{u.role === 'encoder' ? u.sections.map(sectionLabel).join(', ') : '—'}</td>
                  <td>{!u.isActive ? <span className="text-danger">Disabled</span> : isLockedNow(u.lockedUntil) ? <span className="text-warning">Locked out</span> : 'Active'}</td>
                  <td className="muted">{u.lastLoginAt ? formatMomentDate(u.lastLoginAt) : 'Never'}</td>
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
            reloadOwners()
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
            reloadOwners()
          }}
        />
      )}
    </div>
  )
}

// Which kinds of stock an encoder keeps.
function SectionChecks({ value, onChange }: { value: Section[]; onChange: (value: Section[]) => void }) {
  return (
    <fieldset className="checkbox-group">
      <legend className="field-label">Keeps stock in</legend>
      {SECTIONS.map((s) => (
        <label key={s.value} className="checkbox">
          <input type="checkbox" checked={value.includes(s.value)} onChange={(e) => onChange(e.target.checked ? [...value, s.value] : value.filter((v) => v !== s.value))} />
          {s.label}
        </label>
      ))}
    </fieldset>
  )
}

const NO_SECTION = 'Pick at least one kind of stock the user keeps'

function NewUserPanel({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [userId, setUserId] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('encoder')
  const [sections, setSections] = useState<Section[]>(DEFAULT_SECTIONS)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!userId.trim() || !name.trim()) return setError('Enter a username and name')
    if (role === 'encoder' && !sections.length) return setError(NO_SECTION)
    if (password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`)
    setIsSaving(true)
    setError('')
    try {
      await usersApi.create({ userId, name, password, role, sections })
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
        <SelectField label="Role" options={ROLE_OPTIONS} value={role} onChange={(e) => setRole(e.target.value as Role)} hint="Encoders keep their own stock. Admins manage users, import workbooks, see the Activity log and can change everyone's stock." />
        {role === 'encoder' && <SectionChecks value={sections} onChange={setSections} />}
      </div>
    </SidePanel>
  )
}

function EditUserPanel({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const { user: me } = useAuth()
  const isSelf = me!._id === user._id
  const [name, setName] = useState(user.name)
  const [role, setRole] = useState<Role>(user.role)
  const [sections, setSections] = useState<Section[]>(user.sections)
  const [isActive, setIsActive] = useState(user.isActive)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (role === 'encoder' && !sections.length) return setError(NO_SECTION)
    if (password && password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`)
    setIsSaving(true)
    setError('')
    try {
      await usersApi.update(user._id, { name, role, isActive, ...(role === 'encoder' && { sections }) })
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
        {role === 'encoder' && <SectionChecks value={sections} onChange={setSections} />}
        <label className="checkbox">
          <input type="checkbox" checked={isActive} disabled={isSelf} onChange={(e) => setIsActive(e.target.checked)} />
          Can sign in
        </label>
        <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Leave empty to keep the current password" />
      </div>
    </SidePanel>
  )
}
