import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source = await readFile(new URL('../src/lib/bulk.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { runBulk } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('each action runs once with at most three requests in flight; results retain input order', async () => {
  let active = 0
  let peak = 0
  const calls = []
  const results = await runBulk([1, 2, 3, 4, 5, 6, 7], async (id) => {
    active++
    peak = Math.max(peak, active)
    calls.push(id)
    await new Promise((resolve) => setTimeout(resolve, 8 - id))
    active--
    if (id === 2 || id === 5) throw new Error(`Refused ${id}`)
  })
  assert.equal(peak, 3)
  assert.deepEqual(calls.toSorted(), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(results.filter((r) => r.error).map((r) => r.item), [2, 5])
  assert.deepEqual(results.filter((r) => !r.error).map((r) => r.item), [1, 3, 4, 6, 7])
  assert.equal(results[1].error, 'Refused 2')
})

test('empty selection does nothing; synchronous and non-Error refusals are retained', async () => {
  assert.deepEqual(await runBulk([], () => { throw new Error('Must not run') }), [])
  const results = await runBulk(['a', 'b'], (item) => {
    if (item === 'a') throw new Error('Synchronous refusal')
    return Promise.reject('Server refused')
  })
  assert.equal(results[0].error, 'Synchronous refusal')
  assert.equal(results[1].error, 'Server refused')
})
