// The shapes the API sends. Keep in step with the backend models (backend/src/models).

export type Role = 'admin' | 'encoder'

// Keep in step with backend/src/config/sections.ts.
export type Section = 'giveaways' | 'office' | 'batteries'

export interface User {
  _id: string
  userId: string
  name: string
  role: Role
  // Which kinds of stock they keep.
  sections: Section[]
  isActive: boolean
  lastLoginAt?: string | null
  createdAt?: string
  lockedUntil?: string | null
}

// A user whose stock can be opened.
export interface Owner {
  _id: string
  userId: string
  name: string
  role: Role
  sections: Section[]
  // What each section's stock is called, e.g. "Giveaways (Conference Room)" (backend/src/config/sections.ts).
  stockNames: Record<Section, string>
  isActive: boolean
}

export interface UserRef {
  _id: string
  name: string
  userId?: string
}

export interface Item {
  _id: string
  itemId: string
  name: string
  typeDesign: string
  boxNo: string
  notes: string
  lowStockThreshold: number | null
  balance: number
  transactionCount: number
  lastTransactionDate: string | null
  lastTransactionType: EntryType | null
  archivedAt: string | null
}

export type ItemRef = Pick<Item, '_id' | 'itemId' | 'name' | 'typeDesign' | 'boxNo'> & Partial<Pick<Item, 'balance'>>

export type EntryType = 'IN' | 'OUT' | 'ADJUST'

export interface Entry {
  _id: string
  item: ItemRef | string
  date: string
  type: EntryType
  quantity: number
  countedQuantity?: number
  adjustment?: number
  source: string
  refNo?: string
  notes: string
  endingBalance: number
  release?: Pick<Release, '_id' | 'releaseNo' | 'recipient' | 'refNo' | 'requestedBy' | 'reason'> | null
  createdBy?: UserRef | null
  createdAt: string
}

export type ReleaseStatus = 'released' | 'voided'

export interface ReleaseLine {
  item: ItemRef
  quantity: number
  transaction?: string
}

export interface Release {
  _id: string
  releaseNo: string
  status: ReleaseStatus
  lines: ReleaseLine[]
  recipient: string
  refNo: string
  requestedBy: string
  approvedBy: string
  reason: string
  notes: string
  date: string
  createdBy: UserRef
  createdAt: string
  editedBy?: UserRef | null
  editedAt?: string | null
  voidedBy?: UserRef | null
  voidedAt?: string | null
  voidNote: string
}

export interface Page<T> {
  page: number
  limit: number
  total: number
  totalPages: number
  items?: T[]
}

export interface AuditEntry {
  _id: string
  at: string
  action: string
  actor?: { name?: string; userId?: string; role?: string }
  target?: { type?: string; label?: string }
  changes?: Record<string, { from: unknown; to: unknown }>
  details?: Record<string, unknown>
  section?: Section
  owner?: { user?: string; name?: string }
  ip?: string
}
