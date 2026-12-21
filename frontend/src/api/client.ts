import axios from 'axios'
import type { Section } from './types'

// In dev, Vite proxies /api to the backend (see vite.config.js). In production the backend
// serves this app, so /api is the same site.
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  // Lists go out as repeated keys (?status=a&status=b), which Express reads as an array.
  paramsSerializer: { indexes: null },
})

// The section the pages show and whose stock it is (features/section/SectionProvider.tsx), sent
// with every request. The server uses the owner for the manager only; an encoder always gets their own.
let section: Section | null = null
let owner: string | null = null

export function setRequestScope(scope: { section: Section; owner: string | null }) {
  section = scope.section
  owner = scope.owner
}

api.interceptors.request.use((config) => {
  if (section && !config.headers['X-Section']) config.headers['X-Section'] = section
  if (owner && !config.headers['X-Owner']) config.headers['X-Owner'] = owner
  return config
})

// Drops empty strings and empty lists, so they don't show up in the query string.
export function cleanParams<T extends Record<string, unknown>>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => (Array.isArray(value) ? value.length : value !== '' && value != null)),
  ) as Partial<T>
}

// The message to show for a failed request: the server's, or a plain fallback.
export function getErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const e = err as { response?: { data?: { message?: string } }; message?: string }
  if (e?.response?.data?.message) return e.response.data.message
  if (e?.message === 'Network Error') return 'Cannot reach the server. Check your internet connection.'
  return fallback
}

export default api
