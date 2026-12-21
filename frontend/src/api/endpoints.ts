import api, { cleanParams } from './client'
import type { AuditEntry, Entry, Item, Owner, Release, User } from './types'

// Every API call the screens make, in one place.

export const auth = {
  me: () => api.get<{ user: User }>('/auth/me').then((r) => r.data.user),
  login: (userId: string, password: string) => api.post<{ user: User }>('/auth/login', { userId, password }).then((r) => r.data.user),
  logout: () => api.post('/auth/logout'),
}

export interface ItemQuery {
  search?: string
  type?: string
  box?: string
  stock?: '' | 'in' | 'out' | 'low'
  archived?: '' | '1'
  sort?: string
  page?: number
  limit?: number
}
export interface Paged<T> {
  page: number
  limit: number
  total: number
  totalPages: number
  rows: T[]
}
export interface ItemFields {
  name: string
  typeDesign: string
  boxNo: string
  notes: string
  lowStockThreshold?: number | null
}

export const items = {
  list: (query: ItemQuery) =>
    api.get<{ items: Item[]; page: number; limit: number; total: number; totalPages: number }>('/items', { params: cleanParams({ ...query }) }).then((r) => ({ ...r.data, rows: r.data.items })),
  facets: () => api.get<{ types: string[]; boxes: string[] }>('/items/facets').then((r) => r.data),
  get: (id: string) => api.get<{ item: Item; entries: Entry[]; pending: Release[] }>(`/items/${id}`).then((r) => r.data),
  create: (fields: ItemFields & { openingQuantity?: number | ''; date?: string; source?: string }) =>
    api.post<{ item: Item }>('/items', fields).then((r) => r.data.item),
  update: (id: string, fields: Partial<ItemFields>) => api.patch<{ item: Item }>(`/items/${id}`, fields).then((r) => r.data.item),
  archive: (id: string) => api.post<{ item: Item }>(`/items/${id}/archive`).then((r) => r.data.item),
  restore: (id: string) => api.post<{ item: Item }>(`/items/${id}/restore`).then((r) => r.data.item),
}

export interface LineInput {
  item: string
  quantity: number
}

export const stock = {
  list: (query: { from?: string; to?: string; type?: string; item?: string; page?: number; limit?: number }) =>
    api.get<{ entries: Entry[]; page: number; total: number; totalPages: number }>('/stock', { params: cleanParams(query) }).then((r) => r.data),
  receive: (body: { date: string; source: string; notes: string; lines: LineInput[] }) => api.post<{ entries: Entry[] }>('/stock/receive', body).then((r) => r.data),
  count: (body: { item: string; date: string; countedQuantity: number; notes: string }) => api.post<{ entry: Entry }>('/stock/count', body).then((r) => r.data.entry),
  rollback: (id: string) => api.delete(`/stock/${id}`),
}

export interface ReleaseInput {
  date: string
  recipient: string
  refNo: string
  requestedBy: string
  reason: string
  notes: string
  lines: LineInput[]
  approveNow?: boolean
}

export const releases = {
  list: (query: { status?: string[]; search?: string; from?: string; to?: string; mine?: '1' | ''; page?: number; limit?: number }) =>
    api.get<{ releases: Release[]; page: number; total: number; totalPages: number }>('/releases', { params: cleanParams(query) }).then((r) => r.data),
  get: (id: string) => api.get<{ release: Release }>(`/releases/${id}`).then((r) => r.data.release),
  create: (body: ReleaseInput) => api.post<{ release: Release }>('/releases', body).then((r) => r.data.release),
  approve: (id: string) => api.post<{ release: Release }>(`/releases/${id}/approve`).then((r) => r.data.release),
  reject: (id: string, note: string) => api.post<{ release: Release }>(`/releases/${id}/reject`, { note }).then((r) => r.data.release),
  cancel: (id: string) => api.post<{ release: Release }>(`/releases/${id}/cancel`).then((r) => r.data.release),
  void: (id: string, note: string) => api.post<{ release: Release }>(`/releases/${id}/void`, { note }).then((r) => r.data.release),
}

export interface Dashboard {
  itemCount: number
  outOfStock: number
  lowStock: Item[]
  pendingCount: number
  pending: Release[]
  releasedThisMonth: number
  recent: Release[]
}
export const dashboard = () => api.get<Dashboard>('/dashboard').then((r) => r.data)

export type ReportKind = 'summary' | 'movement' | 'released'
export const reports = {
  get: <T,>(kind: ReportKind, params: Record<string, string>) => api.get<T>(`/reports/${kind}`, { params }).then((r) => r.data),
  download: (kind: ReportKind, params: Record<string, string>) =>
    api.get<Blob>(`/reports/${kind}`, { params: { ...params, format: 'xlsx' }, responseType: 'blob' }),
}

// Whose stock the manager can open.
export const listOwners = () => api.get<{ owners: Owner[] }>('/owners').then((r) => r.data.owners)

export const users = {
  list: () => api.get<{ users: User[] }>('/users').then((r) => r.data.users),
  create: (body: { userId: string; name: string; password: string; role: string }) => api.post<{ user: User }>('/users', body).then((r) => r.data.user),
  update: (id: string, body: Partial<Pick<User, 'name' | 'role' | 'isActive'>>) => api.patch<{ user: User }>(`/users/${id}`, body).then((r) => r.data.user),
  resetPassword: (id: string, password: string) => api.post(`/users/${id}/password`, { password }),
  unlock: (id: string) => api.post<{ unlocked: boolean }>(`/users/${id}/unlock`).then((r) => r.data.unlocked),
}

// The workbook import's report (backend/src/services/import.service.ts).
export interface ImportReport {
  section: string
  items: number
  stockIns: number
  releases: number
  piecesOut: number
  fixes: string[]
  problems: string[]
  mismatches: string[]
  suffixed: number
  itemIds: { first: string; last: string } | null
  releaseNos: { first: string; last: string } | null
  saved: boolean
}

// Sends the file as the request body. apply: false only checks it.
export const importWorkbook = (file: File, { filedBy, apply }: { filedBy: string; apply: boolean }) =>
  api
    .post<{ report: ImportReport }>('/import', file, {
      params: cleanParams({ filedBy, apply: apply ? '1' : '' }),
      headers: { 'Content-Type': 'application/octet-stream' },
    })
    .then((r) => r.data.report)

export const audit = (query: { type?: string; owner?: string; section?: string; from?: string; to?: string; search?: string; page?: number }) =>
  api
    .get<{ entries: AuditEntry[]; types: { value: string; label: string }[]; page: number; total: number; totalPages: number }>('/audit', { params: cleanParams(query) })
    .then((r) => r.data)
