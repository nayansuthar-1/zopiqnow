import { api } from '../lib/api'
import { useQuery } from '../lib/useQuery'
import { ExportCsv } from '../ui/ExportCsv'
import { Banner, Button, Card, CardSkeleton, DataTable, EmptyState, Select, Td, Th } from '../ui/primitives'
import { useUrlState } from '../ui/urlState'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function OrderInsights({ days }: { days: number }) {
  const [town, setTown] = useUrlState('town', '')
  const { data: result, error, refresh } = useQuery(['order-insights', days, town], () => api.orderInsights(days, town || null))
  const data = result ?? null

  const stages = data ? [
    { label: 'Placed', count: data.funnel.placed },
    { label: 'Known accepted', count: data.funnel.accepted },
    { label: 'Known collected', count: data.funnel.picked_up },
    { label: 'Delivered', count: data.funnel.delivered },
  ] : []
  const peak = Math.max(1, ...(data?.demand.map((d) => d.orders) ?? []))

  return (
    <section aria-labelledby="order-insights-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="order-insights-heading" className="text-base font-bold text-ink">Order diagnostics</h2>
          <p className="text-sm text-ink-muted">Orders placed in the last {days} days, with their current outcomes.</p>
        </div>
        <Button variant="secondary" size="sm" onClick={refresh}>Refresh diagnostics</Button>
      </div>
      <Select label="Diagnostic service area" value={town} onChange={(e) => setTown(e.target.value)} className="max-w-xs">
        <option value="">All towns</option>
        {town && !data?.towns.some((t) => t.id === town) && <option value={town}>{town}</option>}
        {data?.towns.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </Select>
      {error ? <Banner tone="error">{error} Choose All towns or refresh to retry.</Banner> : data === null ? (
        <CardSkeleton rows={4} />
      ) : (
        <>
          <Card>
            <h3 className="font-semibold text-ink">Recorded order progress</h3>
            <p className="mt-1 mb-4 text-sm text-ink-muted">
              {data.funnel.open_orders} still open · {data.funnel.cancelled} cancelled · {data.funnel.rejected} rejected.
              Open orders may still progress. Accepted and collected are established from saved milestones or later states;
              older cancelled orders may have incomplete evidence. A gap means not yet reached or not recorded, not confirmed loss.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {stages.map((s) => (
                <div key={s.label}>
                  <p className="text-sm text-ink-muted">{s.label}</p>
                  <p className="my-1 text-2xl font-bold tabular-nums text-ink">{s.count}</p>
                  <progress className="h-2 w-full appearance-none [&::-webkit-progress-bar]:bg-canvas [&::-webkit-progress-value]:bg-brand-ink [&::-moz-progress-bar]:bg-brand-ink" max={Math.max(1, data.funnel.placed)} value={s.count} aria-label={`${s.label}: ${s.count} of ${data.funnel.placed} placed`} />
                  <p className="text-xs text-ink-muted">{data.funnel.placed ? `${Math.round(s.count * 100 / data.funnel.placed)}% of placed` : 'No orders'}</p>
                </div>
              ))}
            </div>
          </Card>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-ink">Why orders ended</h3>
              <ExportCsv rows={data.reasons} filename={`order-outcomes-${days}d`} columns={[
                { label: 'Outcome', value: (r) => r.status },
                { label: 'Reason', value: (r) => r.reason },
                { label: 'Orders', value: (r) => r.orders },
                { label: 'Share of outcome (%)', value: (r) => r.share },
              ]} />
            </div>
            {data.reasons.length === 0 ? <EmptyState title="No cancellations or rejections" body="Reasons will appear when an order in this window ends that way." /> : (
              <DataTable label="Cancellation and rejection reasons" minWidth={600}>
                <thead><tr><Th>Outcome</Th><Th>Recorded reason</Th><Th align="right">Orders</Th><Th align="right">Share of outcome</Th></tr></thead>
                <tbody>{data.reasons.map((r) => (
                  <tr key={`${r.status}:${r.reason}`}>
                    <Td>{r.status === 'cancelled' ? 'Cancelled' : 'Rejected'}</Td><Td>{r.reason}</Td><Td align="right">{r.orders}</Td><Td align="right">{r.share}%</Td>
                  </tr>
                ))}</tbody>
              </DataTable>
            )}
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-ink">When demand arrives</h3>
                <p className="mt-1 text-sm text-ink-muted">Placed orders by weekday and hour in India time (IST), including orders later cancelled. Towns follow the restaurant’s current service area.</p>
              </div>
              <ExportCsv rows={data.demand} filename={`hourly-demand-${days}d`} columns={[
                { label: 'Weekday', value: (r) => WEEKDAYS[r.weekday - 1] },
                { label: 'Hour (IST)', value: (r) => r.hour },
                { label: 'Placed orders', value: (r) => r.orders },
              ]} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] border-separate border-spacing-1 text-xs" aria-label="Placed orders by weekday and hour in IST">
                <thead><tr><th scope="col">Day</th>{Array.from({ length: 24 }, (_, hour) => <th scope="col" key={hour} className="font-medium text-ink-muted">{String(hour).padStart(2, '0')}</th>)}</tr></thead>
                <tbody>{WEEKDAYS.map((day, i) => (
                  <tr key={day}>
                    <th scope="row" className="pr-2 text-left font-medium text-ink-muted">{day}</th>
                    {data.demand.filter((d) => d.weekday === i + 1).map((d) => (
                      <td key={d.hour} title={`${day} ${String(d.hour).padStart(2, '0')}:00 IST: ${d.orders} orders`} className={`rounded-xs p-1.5 text-center tabular-nums ${d.orders === 0 ? 'bg-canvas text-ink-muted' : d.orders / peak > 0.6 ? 'bg-brand-ink text-white' : 'bg-brand-soft text-brand-ink'}`}>
                        {d.orders}
                      </td>
                    ))}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </section>
  )
}
