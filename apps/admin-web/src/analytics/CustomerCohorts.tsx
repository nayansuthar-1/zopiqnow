import { api } from '../lib/api'
import { useQuery } from '../lib/useQuery'
import { ExportCsv } from '../ui/ExportCsv'
import { Banner, Button, Card, CardSkeleton, DataTable, EmptyState, SegmentedControl, Td, Th } from '../ui/primitives'
import { useUrlState } from '../ui/urlState'

const WEEKS = ['4', '8', '12'] as const
const weekLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export function CustomerCohorts() {
  const [weeks, setWeeks] = useUrlState('weeks', '8', WEEKS)
  const { data: result, error, refresh } = useQuery(['customer-cohorts', weeks], () => api.customerCohorts(Number(weeks)))
  const data = result ?? null

  return (
    <section aria-labelledby="customer-cohorts-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="customer-cohorts-heading" className="text-base font-bold text-ink">Do customers come back?</h2>
        <Button variant="secondary" size="sm" onClick={refresh}>Refresh customer report</Button>
      </div>
      <p className="max-w-3xl text-sm text-ink-muted">
        Customers with delivered orders, grouped by when those orders were placed.
        Weeks run Monday to Sunday in IST. This report covers all towns; its window
        is separate from the daily order diagnostics above. The current week is still in progress.
      </p>
      <SegmentedControl label="Customer cohort window" value={weeks} onChange={setWeeks} options={WEEKS.map((w) => ({ value: w, label: `${w} weeks` }))} />
      {error ? <Banner tone="error">{error}</Banner> : data === null ? <CardSkeleton rows={2} /> : (
        <>
          <div className="flex justify-end">
            <ExportCsv rows={data.weekly} filename={`weekly-customers-${weeks}w`} columns={[
              { label: 'Week starting (IST)', value: (w) => w.week },
              { label: 'Delivered customers', value: (w) => w.customers },
              { label: 'New', value: (w) => w.new_customers },
              { label: 'Returning', value: (w) => w.returning_customers },
              { label: 'Week in progress', value: (w) => w.partial },
            ]} />
          </div>
          <DataTable label="Weekly new and returning customers" minWidth={650}>
            <thead><tr><Th>Week starting</Th><Th align="right">Customers</Th><Th align="right">New</Th><Th align="right">Returning</Th></tr></thead>
            <tbody>{data.weekly.map((w) => <tr key={w.week}>
              <Td>{weekLabel(w.week)}{w.partial && <span className="ml-2 text-xs text-ink-muted">in progress</span>}</Td>
              <Td align="right">{w.customers}</Td><Td align="right">{w.new_customers}</Td><Td align="right">{w.returning_customers}</Td>
            </tr>)}</tbody>
          </DataTable>
          <Card>
            <h3 className="font-semibold text-ink">Return rate by first-order week</h3>
            <p className="mt-1 mb-4 text-sm text-ink-muted">
              Each row starts with customers’ first delivered order on record.
              A cell shows how many of that group ordered in that later week;
              the same person counts once per cell. A dash is a week that has not
              happened, and * marks the current, incomplete week. Historical deletions
              can remove orders from these calculations.
            </p>
            {data.cohorts.length === 0 ? <EmptyState title="No new delivered customers in this window" body="Returning customers can still appear in the weekly table above." /> : (
              <DataTable label="Customer cohort return rates" minWidth={Math.max(650, Number(weeks) * 80 + 220)}>
                <thead><tr><Th>First week</Th><Th align="right">New customers</Th>{Array.from({ length: Number(weeks) }, (_, i) => <Th key={i} align="right">Week {i}</Th>)}</tr></thead>
                <tbody>{data.cohorts.map((c) => <tr key={c.cohort_week}>
                  <Td>{weekLabel(c.cohort_week)}</Td><Td align="right">{c.customers}</Td>
                  {c.retention.map((cell) => <Td key={cell.offset} align="right">
                    {cell.percent === null ? '—' : <span title={`${cell.customers} of ${c.customers} customers${cell.partial ? '; week in progress' : ''}`}>{cell.percent}%{cell.partial ? '*' : ''}</span>}
                  </Td>)}
                </tr>)}</tbody>
              </DataTable>
            )}
          </Card>
        </>
      )}
    </section>
  )
}
