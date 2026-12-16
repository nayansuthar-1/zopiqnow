import { api } from '../lib/api'
import { useQuery } from '../lib/useQuery'
import { PageHeader } from '../ui/AppShell'
import { Banner, Button, DataTable, EmptyState, PageBody, Pager, SegmentedControl, Select, StatTile, TableSkeleton, Td, Th } from '../ui/primitives'
import { useUrlPage, useUrlState } from '../ui/urlState'

const PAGE_SIZE = 50
const KINDS = ['consents', 'closures'] as const
const SURFACES = ['all', 'customer', 'vendor', 'rider'] as const

export function CompliancePage() {
  const [kind, setKind] = useUrlState('kind', 'consents', KINDS)
  const [surface, setSurface] = useUrlState('app', 'all', SURFACES)
  const [page, setPage] = useUrlPage()
  const appliedSurface = kind === 'closures' || surface === 'all' ? null : surface
  const { data: result, error, refresh } = useQuery(['compliance', kind, appliedSurface, page], () => api.compliance(kind, appliedSurface, PAGE_SIZE, page * PAGE_SIZE))
  const data = result ?? null

  return (
    <>
      <PageHeader title="Compliance records" subtitle="Recorded policy acceptances and completed account closures. Read-only."
        action={<Button variant="secondary" size="sm" onClick={refresh}>Refresh records</Button>} />
      <PageBody className="space-y-5">
        {data && <div className="grid gap-3 sm:grid-cols-2">
          <StatTile label="Policy acceptance records" value={String(data.acceptance_count)} sub="All versions and apps; not a count of people" />
          <StatTile label="Completed account closures" value={String(data.closure_count)} sub="Anonymous closure receipts retained by the system" />
        </div>}
        <Banner tone="info">
          Closures have already completed; this is not a pending-request queue. The closure token is anonymous
          and cannot recover the departed account. Consent records show the version and document slugs
          actually accepted. They do not establish that every current user has accepted the latest policy.
        </Banner>
        <div className="flex flex-wrap items-end gap-4">
          <SegmentedControl label="Compliance record kind" value={kind} options={[
            { value: 'consents', label: 'Policy acceptances' },
            { value: 'closures', label: 'Completed closures' },
          ]} onChange={(next) => { setPage(0); setKind(next) }} />
          {kind === 'consents' && <Select size="sm" label="App" value={surface} onChange={(e) => {
            setPage(0)
            setSurface(e.target.value as typeof surface)
          }}>
            {SURFACES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All apps' : s}</option>)}
          </Select>}
        </div>
        {error ? <Banner tone="error">{error}</Banner> : data === null ? <TableSkeleton /> : (
          <>
            <p className="text-sm text-ink-muted">{data.total_count} matching records · page {page + 1}</p>
            {(kind === 'consents' ? data.acceptances.length : data.closures.length) === 0 ? (
              <EmptyState title="No records on this page" body="Try another app, record kind or page." />
            ) : kind === 'consents' ? (
              <DataTable label="Policy acceptance records" minWidth={900}>
                <thead><tr><Th>Accepted at</Th><Th>Account ID</Th><Th>App</Th><Th>Version</Th><Th>Documents accepted</Th></tr></thead>
                <tbody>{data.acceptances.map((a) => <tr key={a.id}>
                  <Td>{new Date(a.accepted_at).toLocaleString('en-IN')}</Td>
                  <Td><code className="text-xs">{a.user_id}</code></Td>
                  <Td>{a.surface}</Td><Td>{a.version}</Td><Td>{a.documents.join(', ') || 'No documents recorded'}</Td>
                </tr>)}</tbody>
              </DataTable>
            ) : (
              <DataTable label="Completed account closures" minWidth={700}>
                <thead><tr><Th>Completed at</Th><Th>Anonymous receipt token</Th><Th align="right">Food order records retained</Th></tr></thead>
                <tbody>{data.closures.map((d) => <tr key={d.token}>
                  <Td>{new Date(d.deleted_at).toLocaleString('en-IN')}</Td>
                  <Td><code className="text-xs break-all">{d.token}</code></Td>
                  <Td align="right">{d.orders_kept}</Td>
                </tr>)}</tbody>
              </DataTable>
            )}
            <Pager page={page} pages={Math.max(1, Math.ceil(data.total_count / PAGE_SIZE))} onChange={setPage} />
          </>
        )}
      </PageBody>
    </>
  )
}
