import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { QueryClient } from '../lib/queryClient'
import { QueryContext } from '../lib/queryContext'
import { onQueryChange } from '../lib/queryChanges'

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient())
  useEffect(() => {
    const unsubscribe = onQueryChange((prefixes) => client.invalidate(prefixes))
    const focus = () => {
      if (document.visibilityState !== 'hidden') client.refreshActive()
    }
    const online = () => client.refreshActive(true)
    window.addEventListener('focus', focus)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', focus)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [client])
  return <QueryContext value={client}>{children}</QueryContext>
}
