import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { AdminAttention } from '../lib/api'
import { useOpsEvents } from './opsEvents'
import { Banner, Button, Icon, Modal } from './primitives'

export function AttentionBell() {
  const { revision, live } = useOpsEvents()
  const [data, setData] = useState<AdminAttention | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    void api.attention().then(
      (next) => {
        if (!active) return
        setData(next)
        setError(null)
      },
      (e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : String(e))
      },
    )
    return () => { active = false }
  }, [revision, retry])

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="w-full justify-between"
        aria-label={`Needs attention: ${error ? 'could not refresh' : data ? `${data.total} open queue items` : 'loading'}`}
        onClick={() => setOpen(true)}
      >
        <span className="flex items-center gap-2">
          <Icon name="bellRinging" className="size-4" /> Attention
        </span>
        <span className={error || (data?.total ?? 0) > 0 ? 'text-non-veg-ink' : 'text-ink-muted'}>
          {error ? '!' : data ? data.total : '…'}
        </span>
      </Button>
      {open && (
        <Modal title="Needs attention" onClose={() => setOpen(false)} footer={
          <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
        }>
          {error && <Banner tone="error">Could not refresh. {error}</Banner>}
          <p className="mb-3 text-xs text-ink-muted">
            {live ? 'Live updates' : 'Refreshes every minute'} · open queue items,
            with refunds first and oldest items first within each queue.
            {error && ' The last successful counts below may be out of date.'}
          </p>
          <div className="mb-4 flex flex-wrap gap-3 text-sm font-medium text-brand-ink">
            <Link to="/alerts" onClick={() => setOpen(false)}>Alerts ({data?.alerts ?? '…'})</Link>
            <Link to="/support?filter=open" onClick={() => setOpen(false)}>Tickets ({data?.tickets ?? '…'})</Link>
            <Link to="/refunds?filter=open" onClick={() => setOpen(false)}>Refunds ({data?.refunds ?? '…'})</Link>
          </div>
          {data === null ? (
            <p className="text-sm text-ink-muted">{error ? 'Counts unavailable.' : 'Loading queues…'}</p>
          ) : data.total === 0 ? (
            <p className="text-sm text-ink-muted">No open alerts, tickets or refunds needing attention.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.items.map((item) => (
                <li key={item.id} className="py-3">
                  <Link to={item.href} onClick={() => setOpen(false)} className="text-sm font-medium text-brand-ink hover:underline">
                    {item.title}
                  </Link>
                  <p className="mt-1 text-xs text-ink-muted">
                    {new Date(item.created_at).toLocaleString('en-IN')}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" size="sm" onClick={() => setRetry((n) => n + 1)}>
            Refresh queues
          </Button>
        </Modal>
      )}
    </>
  )
}
