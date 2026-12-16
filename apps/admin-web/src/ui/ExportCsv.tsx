import type { CsvColumn } from '../lib/csv'
import { downloadCsv } from '../lib/csv'
import { todayLocal } from '../lib/dates'
import { Button } from './primitives'

export function ExportCsv<T>({ rows, columns, filename }: {
  rows: readonly T[] | null
  columns: readonly CsvColumn<T>[]
  filename: string
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={!rows?.length}
      title="Exports only the rows currently displayed, using raw rupee amounts. Other pages are not included."
      onClick={() => rows && downloadCsv(`${filename}-${todayLocal()}.csv`, rows, columns)}
    >
      Export CSV{rows ? ` (${rows.length} shown)` : ''}
    </Button>
  )
}
