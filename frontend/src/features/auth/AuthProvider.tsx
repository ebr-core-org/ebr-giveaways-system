import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import api from '../../api/client'
import { auth as authApi } from '../../api/endpoints'
import { AuthContext, type AuthValue } from './AuthContext'
import type { User } from '../../api/types'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Restore the session from the httpOnly cookie on first load.
  useEffect(() => {
    authApi
      .me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false))
  }, [])

  // Any 401 from a protected endpoint means the session ended: drop back to the login screen.
  useEffect(() => {
    const id = api.interceptors.response.use(undefined, (err) => {
      const url = err.config?.url ?? ''
      if (err.response?.status === 401 && !url.startsWith('/auth/')) setUser(null)
      return Promise.reject(err)
    })
    return () => api.interceptors.response.eject(id)
  }, [])

  const login = useCallback(async (userId: string, password: string) => {
    const loggedIn = await authApi.login(userId, password)
    setUser(loggedIn)
    return loggedIn
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      setUser(null)
    }
  }, [])

  const value = useMemo<AuthValue>(() => ({ user, isLoading, login, logout }), [user, isLoading, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
