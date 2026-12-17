import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react'
import { getErrorMessage } from '../api/client'

// Loads data for a page: runs `load` now and whenever `deps` change, and on reload().
// Only the latest request's answer is kept, so a slow old one can't overwrite a newer one.
// isLoading: the answer for the current deps hasn't arrived yet (the previous data stays shown).
// refreshMs: also reloads on that interval, quietly.
export function useQuery<T>(load: () => Promise<T>, deps: DependencyList, { refreshMs }: { refreshMs?: number } = {}) {
  const key = JSON.stringify(deps)
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  // The deps the last finished request was for.
  const [doneKey, setDoneKey] = useState<string | null>(null)
  const latest = useRef(0)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  const run = useCallback((forKey: string) => {
    const id = ++latest.current
    loadRef.current().then(
      (result) => {
        if (id !== latest.current) return
        setData(result)
        setError('')
        setDoneKey(forKey)
      },
      (err) => {
        if (id !== latest.current) return
        setError(getErrorMessage(err))
        setDoneKey(forKey)
      },
    )
  }, [])

  useEffect(() => {
    run(key)
  }, [key, run])

  useEffect(() => {
    if (!refreshMs) return
    const timer = setInterval(() => run(key), refreshMs)
    return () => clearInterval(timer)
  }, [refreshMs, run, key])

  const reload = useCallback(() => run(key), [run, key])
  return { data, error, isLoading: doneKey !== key, reload, setData }
}
