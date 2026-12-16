import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, statusOf } from '../lib/api'
import type { RestaurantRow, Status } from '../lib/api'
import { useQuery } from '../lib/useQuery'
import { PageHeader } from '../ui/AppShell'
import {
  Banner,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PageBody,
  Pill,
  SegmentedControl,
  TableSkeleton,
  Td,
  Th,
} from '../ui/primitives'

const statusLabels: Record<Status, string> = {
  live: 'Live',
  paused: 'Paused by kitchen',
  draft: 'Draft',
  delisted: 'Delisted',
}

/// The same five choices the hand-rolled pill row offered, in the shape the rest
/// of the console's filters use. Written out rather than derived from
/// `statusLabels` so that 'all' — which is not a `Status` and has no entry there
/// — is not a special case threaded through a map.
const filterOptions: { value: Status | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'live', label: statusLabels.live },
  { value: 'paused', label: statusLabels.paused },
  { value: 'draft', label: statusLabels.draft },
  { value: 'delisted', label: statusLabels.delisted },
]

const statusTones: Record<Status, 'live' | 'warn' | 'neutral' | 'danger'> = {
  live: 'live',
  paused: 'warn',
  draft: 'neutral',
  delisted: 'danger',
}

function StatusPill({ status }: { status: Status }) {
  return <Pill tone={statusTones[status]}>{statusLabels[status]}</Pill>
}

export function RestaurantsPage() {
  const navigate = useNavigate()
  const queryResult = useQuery(['restaurants'], api.listRestaurants)
  const rows = queryResult.data ?? null
  const [actionError, setError] = useState<string | null>(null)
  const error = actionError ?? queryResult.error
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [confirming, setConfirming] = useState<RestaurantRow | null>(null)
  const [deleting, setDeleting] = useState<RestaurantRow | null>(null)
  const [busy, setBusy] = useState(false)

  function refresh() {
    setError(null)
    queryResult.refresh()
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows ?? []).filter((r) => {
      if (filter !== 'all' && statusOf(r) !== filter) return false
      if (!q) return true
      return (
        r.name.toLowerCase().includes(q) ||
        (r.city ?? '').toLowerCase().includes(q) ||
        (r.owner_email ?? '').toLowerCase().includes(q)
      )
    })
  }, [rows, query, filter])

  async function unpublish(r: RestaurantRow) {
    setBusy(true)
    setError(null)
    try {
      await api.unpublishRestaurant(r.id)
      setConfirming(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setConfirming(null)
    } finally {
      setBusy(false)
    }
  }

  async function destroy(r: RestaurantRow) {
    setBusy(true)
    setError(null)
    try {
      await api.deleteRestaurant(r.id)
      setDeleting(null)
    } catch (e) {
      // The refusal is the useful part — "has 3 order(s) on record" — so it goes
      // to the page banner rather than vanishing with the dialog.
      setError(e instanceof Error ? e.message : String(e))
      setDeleting(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Restaurants"
        subtitle={
          rows
            ? `${rows.length} on the platform · ${rows.filter((r) => statusOf(r) === 'draft').length} unfinished`
            : undefined
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={refresh}>Refresh</Button>
          <Button onClick={() => navigate('/restaurants/new')}>Add restaurant</Button>
          </div>
        }
      />

      <PageBody>
        {rows && queryResult.fetching && <p role="status" className="mb-3 text-sm text-ink-muted">Refreshing restaurants…</p>}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            className="h-10 w-full max-w-xs rounded-field border border-field bg-white px-3 text-sm outline-none placeholder:text-ink-muted focus:border-brand-ink"
            placeholder="Search name, city, or owner"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <SegmentedControl<Status | 'all'>
            label="Filter restaurants"
            value={filter}
            onChange={setFilter}
            options={filterOptions}
          />
        </div>

        {error && (
          <Banner tone="error" className="mb-4" onDismiss={actionError ? () => setError(null) : undefined}>
            {error}
          </Banner>
        )}

        {rows === null ? (
          queryResult.error ? <EmptyState title="Restaurants could not be loaded" body="Retry to reload the list." action={<Button onClick={refresh}>Retry restaurants</Button>} /> : <TableSkeleton rows={5} />
        ) : visible.length === 0 ? (
          rows.length === 0 ? (
            <EmptyState
              title="No restaurants yet"
              body="Restaurants are onboarded here and nowhere else — there is no self-service signup. Add the first one."
              action={
                <Button onClick={() => navigate('/restaurants/new')}>
                  Add restaurant
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="Nothing matches that"
              body="No restaurant matches this search and filter together. Try clearing one of them."
            />
          )
        ) : (
          <DataTable label="Restaurants" minWidth={820}>
            <thead>
              <tr>
                <Th>Restaurant</Th>
                <Th>Status</Th>
                <Th>Owner</Th>
                <Th align="right">Dishes</Th>
                <Th hideLabel>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const status = statusOf(r)
                return (
                  <tr key={r.id}>
                    <Td>
                      <Link
                        to={`/restaurants/${r.id}`}
                        className="font-semibold text-ink hover:text-brand-ink"
                      >
                        {r.name}
                      </Link>
                      <div className="text-xs text-ink-muted">
                        {r.city ?? 'No city yet'}
                      </div>
                    </Td>
                    <Td>
                      <StatusPill status={status} />
                    </Td>
                    <Td className="text-ink-muted">
                      {r.owner_email ?? (
                        <span className="text-non-veg-ink">No owner</span>
                      )}
                    </Td>
                    <Td className={`px-5 py-3 text-right tabular-nums ${
                        r.menu_item_count === 0 ? 'text-non-veg-ink' : 'text-ink-muted'
                      }`}>
                      {r.menu_item_count}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          disabled={busy || queryResult.fetching}
                          className="h-9 px-3"
                          onClick={() => navigate(`/restaurants/${r.id}`)}
                        >
                          Edit
                        </Button>
                        {r.is_active ? (
                          <Button
                            variant="ghost"
                            disabled={busy || queryResult.fetching}
                            className="h-9 px-3"
                            onClick={() => setConfirming(r)}
                          >
                            Delist
                          </Button>
                        ) : (
                          // Offered on anything not live, and the RPC decides:
                          // a restaurant with orders is refused by name and
                          // count (0044). The list does not carry an order
                          // count, and adding one to grey out a button would
                          // be a query on every row to pre-empt a sentence the
                          // refusal already says better.
                          <Button
                            variant="ghost"
                            disabled={busy || queryResult.fetching}
                            className="h-9 px-3"
                            onClick={() => setDeleting(r)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </DataTable>
        )}
      </PageBody>

      {confirming && (
        <ConfirmDialog
          title={`Delist ${confirming.name}?`}
          // Naming the consequence, and the non-consequence. "Delist" reads like
          // deletion to someone moving quickly, and the orders already in that
          // kitchen are the thing they would be afraid of losing.
          body="Customers will stop seeing this restaurant immediately. Orders already placed are unaffected — the kitchen can still see and finish them."
          confirmLabel="Delist"
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void unpublish(confirming)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          // The opposite warning to Delist's. There the fear was losing orders;
          // here the point is that this really does erase, and the one thing it
          // will not erase is a restaurant somebody has ordered from.
          body="This erases the restaurant and its menu, hours, licence, bank details and team. It cannot be undone. A restaurant that has taken even one order cannot be deleted at all — delist it instead."
          confirmLabel="Delete"
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={() => void destroy(deleting)}
        />
      )}
    </>
  )
}
