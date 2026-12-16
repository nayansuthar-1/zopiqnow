export type CsvCell = string | number | boolean | null | undefined
export type CsvColumn<T> = { label: string; value: (row: T) => CsvCell }

function cell(value: CsvCell): string {
  let text = value == null ? '' : String(value)
  // Quoting alone does not stop Excel from evaluating an untrusted name or
  // reference as a formula. Numbers stay numbers, including negative amounts.
  // eslint-disable-next-line no-control-regex -- Deliberately covers control-prefixed spreadsheet formulas.
  if (typeof value === 'string' && /^[\s\u0000-\u001f\uFEFF]*[=+\-@]/u.test(text)) {
    text = `'${text}`
  }
  return `"${text.replaceAll('"', '""')}"`
}

/// Only the explicit columns enter the file; never serialize an entire RPC row.
/// The BOM keeps names and rupee symbols readable in spreadsheet applications.
export function csvText<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  return '\uFEFF' + [
    columns.map((c) => cell(c.label)).join(','),
    ...rows.map((row) => columns.map((c) => cell(c.value(row))).join(',')),
  ].join('\r\n') + '\r\n'
}

export function downloadCsv<T>(filename: string, rows: readonly T[], columns: readonly CsvColumn<T>[]) {
  const url = URL.createObjectURL(new Blob([csvText(rows, columns)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename.replace(/[^a-z0-9._-]/gi, '-')
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
