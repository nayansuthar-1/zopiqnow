import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { OpsEventsContext } from './opsEvents'

/// One private doorbell for the entire console. It carries no row data. The
/// minute tick covers missed broadcasts and time-based refund deadlines.
export function OpsEventsProvider({ children }: { children: ReactNode }) {
  const [revision, setRevision] = useState(0)
  const [live, setLive] = useState(false)

  useEffect(() => {
    let closed = false
    let pending: ReturnType<typeof setTimeout> | null = null
    const refresh = () => {
      if (!closed && document.visibilityState !== 'hidden') setRevision((n) => n + 1)
    }
    const ring = () => {
      if (pending !== null) return
      pending = setTimeout(() => {
        pending = null
        refresh()
      }, 1000)
    }
    const channel = supabase.channel('ops:orders', { config: { private: true } })
    void supabase.realtime.setAuth().then(() => {
      if (closed) return
      channel.on('broadcast', { event: 'changed' }, ring).subscribe((status) => {
        if (closed) return
        setLive(status === 'SUBSCRIBED')
        // A reconnected socket does not replay what happened while it was out.
        if (status === 'SUBSCRIBED') ring()
      })
    }).catch(() => { if (!closed) setLive(false) })

    const fallback = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      closed = true
      clearInterval(fallback)
      if (pending !== null) clearTimeout(pending)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      void supabase.removeChannel(channel)
    }
  }, [])

  const value = useMemo(() => ({ revision, live }), [revision, live])
  return <OpsEventsContext value={value}>{children}</OpsEventsContext>
}
