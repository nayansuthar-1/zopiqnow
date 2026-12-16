import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from 'react'
import { QueryContext } from './queryContext'
import type { QueryKey } from './queryClient'

export function useQuery<T>(key: QueryKey, load: () => Promise<T>) {
  const client = useContext(QueryContext)
  if (!client) throw new Error('useQuery requires QueryProvider.')
  const cacheKey = JSON.stringify(key)
  const loadRef = useRef(load)
  loadRef.current = load
  const subscribe = useCallback((listener: () => void) => client.subscribe(cacheKey, listener), [client, cacheKey])
  const getSnapshot = useCallback(() => client.snapshot<T>(cacheKey), [client, cacheKey])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)
  useEffect(() => {
    void client.fetch(cacheKey, loadRef.current).catch(() => {})
  }, [client, cacheKey])
  const refresh = useCallback(() => {
    void client.fetch(cacheKey, loadRef.current, true).catch(() => {})
  }, [client, cacheKey])
  return { ...snapshot, refresh }
}
