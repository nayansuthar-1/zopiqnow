import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source = await readFile(new URL('../src/lib/queryChanges.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { onQueryChange, rpcChanged } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('catalogue mutations notify related reads, including edits made outside the list', () => {
  const changes = []
  const unsubscribe = onQueryChange((prefixes) => changes.push(prefixes))
  rpcChanged('admin_update_restaurant')
  rpcChanged('admin_add_staff')
  rpcChanged('admin_delete_menu_item')
  assert.ok(changes[0].some(([key]) => key === 'restaurants'))
  assert.ok(changes[0].some(([key]) => key === 'reviews'))
  assert.ok(changes[1].some(([key]) => key === 'users'))
  assert.deepEqual(changes[2], [['restaurants']])
  unsubscribe()
})

test('review and order removal invalidate their summaries and recorded history', () => {
  const changes = []
  const unsubscribe = onQueryChange((prefixes) => changes.push(prefixes))
  rpcChanged('admin_delete_review')
  rpcChanged('admin_delete_order')
  assert.deepEqual(changes[0], [['reviews'], ['review-summary'], ['platform']])
  assert.ok(changes[1].some(([key]) => key === 'users'))
  assert.ok(changes[1].some(([key]) => key === 'coupon-performance'))
  assert.ok(changes[1].some(([key]) => key === 'customer-cohorts'))
  unsubscribe()
})

test('reads, bank writes and broadcasts do not invalidate unrelated cached lists; subscriptions end', () => {
  const changes = []
  const unsubscribe = onQueryChange((prefixes) => changes.push(prefixes))
  rpcChanged('admin_list_coupons')
  rpcChanged('admin_get_restaurant_bank')
  rpcChanged('admin_set_bank')
  rpcChanged('admin_send_broadcast')
  assert.equal(changes.length, 0)
  rpcChanged('admin_save_coupon')
  assert.deepEqual(changes[0], [['coupons'], ['coupon-performance']])
  unsubscribe()
  rpcChanged('admin_set_user_blocked')
  assert.equal(changes.length, 1)
})
