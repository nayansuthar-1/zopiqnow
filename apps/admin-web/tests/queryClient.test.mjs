import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source = await readFile(new URL('../src/lib/queryClient.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { QueryClient } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const deferred = () => {
  let resolve, reject
  const promise = new Promise((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

test('shares in-flight requests and keeps a stable snapshot until a real change', async () => {
  const client = new QueryClient()
  const request = deferred()
  let calls = 0
  const load = () => { calls++; return request.promise }
  const initial = client.snapshot('a')
  assert.equal(client.snapshot('a'), initial)
  const first = client.fetch('a', load)
  const second = client.fetch('a', load)
  assert.equal(first, second)
  await Promise.resolve()
  assert.equal(calls, 1)
  assert.equal(client.snapshot('a').fetching, true)
  request.resolve(['result'])
  await first
  assert.deepEqual(client.snapshot('a').data, ['result'])
  assert.equal(client.snapshot('a').fetching, false)
})

test('fresh cache avoids a request; stale refresh retains data while loading', async () => {
  let now = 1000
  const client = new QueryClient(() => now)
  await client.fetch('a', async () => 'first')
  now += 100
  assert.equal(await client.fetch('a', async () => 'unexpected'), 'first')
  now += 30_000
  const request = deferred()
  const next = client.fetch('a', () => request.promise)
  assert.equal(client.snapshot('a').data, 'first')
  assert.equal(client.snapshot('a').fetching, true)
  request.resolve('next')
  await next
  assert.equal(client.snapshot('a').data, 'next')
})

test('an error retains last data, publishes a message and can be retried explicitly', async () => {
  const client = new QueryClient()
  await client.fetch('a', async () => 1)
  await assert.rejects(client.fetch('a', async () => { throw new Error('Offline') }, true), /Offline/)
  assert.equal(client.snapshot('a').data, 1)
  assert.equal(client.snapshot('a').error, 'Offline')
  await client.fetch('a', async () => 2, true)
  assert.equal(client.snapshot('a').error, null)
  assert.equal(client.snapshot('a').data, 2)
})

test('old filters and separate sessions cannot replace another key or client', async () => {
  const client = new QueryClient()
  const old = deferred()
  const pending = client.fetch('old-filter', () => old.promise)
  await client.fetch('new-filter', async () => 'current')
  old.resolve('old')
  await pending
  assert.equal(client.snapshot('new-filter').data, 'current')
  const nextSession = new QueryClient()
  assert.equal(nextSession.snapshot('new-filter').data, undefined)
})

test('a failed refresh revalidates on the next read even if the older result is fresh', async () => {
  const client = new QueryClient()
  await client.fetch('a', async () => 1)
  await assert.rejects(client.fetch('a', async () => { throw new Error('Temporary outage') }, true))
  assert.equal(await client.fetch('a', async () => 2), 2)
  assert.equal(client.snapshot('a').error, null)
})

test('focus refresh only asks active stale queries; listeners unsubscribe', async () => {
  let now = 1000
  const client = new QueryClient(() => now)
  let calls = 0, updates = 0
  const load = async () => ++calls
  const unsubscribe = client.subscribe('a', () => updates++)
  await client.fetch('a', load)
  client.refreshActive()
  await Promise.resolve()
  assert.equal(calls, 1)
  now += 31_000
  client.refreshActive()
  await client.fetch('a', load)
  assert.equal(calls, 2)
  assert.ok(updates >= 4)
  unsubscribe()
  now += 31_000
  client.refreshActive()
  await Promise.resolve()
  assert.equal(calls, 2)
})

test('inactive results are bounded rather than retaining every filter forever', async () => {
  const client = new QueryClient()
  for (let i = 0; i < 110; i++) await client.fetch(String(i), async () => i)
  assert.equal(client.snapshot('0').data, undefined)
  assert.equal(client.snapshot('109').data, 109)
})

test('invalidating a prefix refreshes active variants, without matching similarly named queries', async () => {
  const client = new QueryClient()
  const root = JSON.stringify(['reviews'])
  const filtered = JSON.stringify(['reviews', 'low', 0])
  const other = JSON.stringify(['reviews-archive'])
  let reads = 0
  const load = async () => ++reads
  const unsubscribe = client.subscribe(root, () => {})
  await client.fetch(root, load)
  await client.fetch(filtered, load)
  await client.fetch(other, load)
  client.invalidate([['reviews']])
  assert.equal(await client.fetch(root, load), 4)
  assert.equal(await client.fetch(other, load), 3)
  assert.equal(await client.fetch(filtered, load), 5)
  unsubscribe()
})

test('inactive invalidation makes even a fresh result stale without fetching it', async () => {
  const client = new QueryClient(() => 1000)
  const key = JSON.stringify(['restaurants'])
  let reads = 0
  const load = async () => ++reads
  await client.fetch(key, load)
  client.invalidate([['restaurants']])
  assert.equal(reads, 1)
  assert.equal(client.snapshot(key).data, 1)
  assert.equal(await client.fetch(key, load), 2)
})

test('a read started before mutation cannot overwrite the replacement read', async () => {
  const client = new QueryClient()
  const key = JSON.stringify(['coupons'])
  const before = deferred(), after = deferred()
  let reads = 0
  const load = () => ++reads === 1 ? before.promise : after.promise
  const unsubscribe = client.subscribe(key, () => {})
  const obsolete = client.fetch(key, load)
  await Promise.resolve()
  client.invalidate([['coupons']])
  const replacement = client.fetch(key, load)
  assert.notEqual(obsolete, replacement)
  after.resolve('saved value')
  await replacement
  const saved = client.snapshot(key)
  before.resolve('old value')
  await obsolete
  assert.equal(client.snapshot(key), saved)
  assert.equal(client.snapshot(key).data, 'saved value')
  unsubscribe()
})

test('an obsolete error cannot hide a successful refresh or clear its pending flag', async () => {
  const client = new QueryClient()
  const key = JSON.stringify(['users'])
  const before = deferred(), after = deferred()
  let reads = 0
  const load = () => ++reads === 1 ? before.promise : after.promise
  const unsubscribe = client.subscribe(key, () => {})
  const obsolete = client.fetch(key, load)
  const refused = assert.rejects(obsolete, /Old request failed/)
  await Promise.resolve()
  client.invalidate([['users']])
  const replacement = client.fetch(key, load)
  before.reject(new Error('Old request failed'))
  await refused
  assert.equal(client.snapshot(key).fetching, true)
  assert.equal(client.snapshot(key).error, null)
  after.resolve('blocked')
  await replacement
  assert.equal(client.snapshot(key).data, 'blocked')
  assert.equal(client.snapshot(key).error, null)
  unsubscribe()
})

test('multiple writes detach superseded reads without duplicating the final read', async () => {
  const client = new QueryClient()
  const key = JSON.stringify(['coupons'])
  const first = deferred(), second = deferred(), third = deferred()
  let reads = 0
  const load = () => [first, second, third][reads++].promise
  const unsubscribe = client.subscribe(key, () => {})
  const old = client.fetch(key, load)
  await Promise.resolve()
  client.invalidate([['coupons']])
  const intermediate = client.fetch(key, load)
  await Promise.resolve()
  client.invalidate([['coupons']])
  const final = client.fetch(key, load)
  assert.equal(final, client.fetch(key, load))
  third.resolve('final saved state')
  await final
  first.resolve('old'); second.resolve('intermediate')
  await Promise.all([old, intermediate])
  assert.equal(reads, 3)
  assert.equal(client.snapshot(key).data, 'final saved state')
  unsubscribe()
})
