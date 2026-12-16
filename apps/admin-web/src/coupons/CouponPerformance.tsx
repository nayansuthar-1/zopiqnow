import { api } from '../lib/api'
import { useQuery } from '../lib/useQuery'
import { inr } from '../lib/money'
import {
  Banner,
  Button,
  DataTable,
  EmptyState,
  SegmentedControl,
  TableSkeleton,
  Td,
  Th,
} from '../ui/primitives'
import { useUrlState } from '../ui/urlState'
import { ExportCsv } from '../ui/ExportCsv'

const RANGES = ['7', '30', '90', '0'] as const

export function CouponPerformance() {
  const [days, setDays] = useUrlState('days', '30', RANGES)
  const { data, error, refresh } = useQuery(['coupon-performance', days], () => api.couponPerformance(Number(days)))
  const rows = data ?? null

  return (
    <section aria-labelledby="coupon-performance-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="coupon-performance-title" className="text-base font-bold text-ink">
          Campaign performance
        </h2>
        <div className="flex flex-wrap items-center gap-2">
        <ExportCsv rows={error ? null : rows} filename={`coupon-performance-${days === '0' ? 'all' : `${days}d`}`} columns={[
          { label: 'Code', value: (r) => r.code },
          { label: 'Restaurant', value: (r) => r.restaurant_name },
          { label: 'Funded by', value: (r) => r.funded_by },
          { label: 'Uses', value: (r) => r.redemptions },
          { label: 'Delivered', value: (r) => r.delivered },
          { label: 'Open', value: (r) => r.open_orders },
          { label: 'Cancelled or rejected', value: (r) => r.stopped },
          { label: 'Spend (INR)', value: (r) => r.discount_given },
          { label: 'GMV (INR)', value: (r) => r.gmv },
          { label: 'New customers', value: (r) => r.new_customers },
          { label: 'Returning customers', value: (r) => r.returning_customers },
          { label: 'Spend / GMV (%)', value: (r) => r.discount_to_gmv },
        ]} />
        <Button
          variant="secondary"
          size="sm"
          onClick={refresh}
        >
          Refresh performance
        </Button>
        </div>
      </div>
      <p className="max-w-3xl text-sm text-ink-muted">
        Uses are recorded redemptions in this rolling window. Spend and GMV count
        delivered orders only; spend includes waived delivery, and GMV is the final
        order total. Open and cancelled or rejected orders are shown separately.
        This is a spend ratio, not profit or proof of extra sales.
      </p>
      <SegmentedControl
        label="Campaign performance period"
        value={days}
        onChange={setDays}
        options={RANGES.map((d) => ({
          value: d,
          label: d === '0' ? 'All time' : `Last ${d} days`,
        }))}
      />
      {error ? (
        <Banner tone="error">
          {error}{' '}
          <Button
            variant="ghost"
            size="sm"
            onClick={refresh}
          >
            Retry performance
          </Button>
        </Banner>
      ) : rows === null ? (
        <TableSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          body="Create a coupon to start measuring its performance."
        />
      ) : (
        <DataTable label="Coupon campaign performance" minWidth={1120}>
          <thead>
            <tr>
              <Th>Code / funded by</Th>
              <Th align="right">Uses</Th>
              <Th align="right">Delivered</Th>
              <Th align="right">Open</Th>
              <Th align="right">Cancelled / rejected</Th>
              <Th align="right">Spend</Th>
              <Th align="right">GMV</Th>
              <Th align="right">New customers</Th>
              <Th align="right">Returning</Th>
              <Th align="right">Spend / GMV</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <Td>
                  <p className="font-semibold text-ink">{r.code}</p>
                  <p className="text-ink-muted">{r.restaurant_name ?? 'Platform code'}</p>
                  <p className="text-xs text-ink-muted">
                    {r.funded_by === 'platform' ? 'Platform funded' : 'Restaurant funded'}
                  </p>
                </Td>
                <Td align="right">{r.redemptions}</Td>
                <Td align="right">{r.delivered}</Td>
                <Td align="right">{r.open_orders}</Td>
                <Td align="right">{r.stopped}</Td>
                <Td align="right">{inr(r.discount_given)}</Td>
                <Td align="right">{inr(r.gmv)}</Td>
                <Td align="right">{r.new_customers}</Td>
                <Td align="right">{r.returning_customers}</Td>
                <Td align="right">
                  {r.discount_to_gmv === null ? '—' : `${r.discount_to_gmv}%`}
                </Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <p className="max-w-3xl text-xs text-ink-muted">
        Each delivered customer is counted once per code. New means their first
        delivered order on the platform used this code in this window; everyone
        else is returning. A dash means no delivered GMV. Deleted orders are absent
        because their redemption records are deleted with them. Refunds are not
        deducted from these order totals.
      </p>
    </section>
  )
}
