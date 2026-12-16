export type BulkResult<T> = { item: T; error: string | null }

/// Each row still goes through its existing RPC and audit trail. Three workers
/// bound the request rate; a failure does not discard or retry other results.
export async function runBulk<T>(items: readonly T[], action: (item: T) => Promise<unknown>): Promise<BulkResult<T>[]> {
  const results: BulkResult<T>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      const item = items[index]
      try {
        await action(item)
        results[index] = { item, error: null }
      } catch (e) {
        results[index] = { item, error: e instanceof Error ? e.message : String(e) }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker))
  return results
}
