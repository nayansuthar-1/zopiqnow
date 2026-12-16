import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

// Use the already pinned TypeScript compiler; the tests also run on Node 20,
// which has no built-in TypeScript stripping.
const source = await readFile(new URL('../src/lib/csv.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { csvText } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const columns = [{ label: 'Value', value: (r) => r.value }]

test('CSV preserves Unicode, quotes, commas and multiline content', () => {
  assert.equal(
    csvText([{ value: '₹50, "नाम"\nsecond line' }], columns),
    '\uFEFF"Value"\r\n"₹50, ""नाम""\nsecond line"\r\n',
  )
})

test('untrusted spreadsheet formulas are text, including whitespace/control prefixes', () => {
  for (const value of ['=1+1', '+cmd', '-1+2', '@SUM(A1)', '  =1', '\t+1', '\r\n=1', '\u0000@foo']) {
    assert.ok(csvText([{ value }], columns).includes(`"'${value}"`), value)
  }
})

test('signed numeric amounts, zero, booleans and empty cells keep their values', () => {
  assert.equal(
    csvText([{ value: -50 }, { value: 0 }, { value: true }, { value: null }, { value: undefined }], columns),
    '\uFEFF"Value"\r\n"-50"\r\n"0"\r\n"true"\r\n""\r\n""\r\n',
  )
})

test('only allowlisted columns leave the browser, and only supplied rows', () => {
  const result = csvText([{ value: 'visible', account_number: 'secret-bank', private_note: 'secret' }], columns)
  assert.equal(result, '\uFEFF"Value"\r\n"visible"\r\n')
  assert.equal(csvText([], columns), '\uFEFF"Value"\r\n')
})
