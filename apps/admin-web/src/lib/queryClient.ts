export type QuerySnapshot<T> = {
  data: T | undefined
  error: string | null
  fetching: boolean
  updatedAt: number
}

export type QueryKey = readonly (string | number | boolean | null)[]

type Entry = {
  snapshot: QuerySnapshot<unknown>
  listeners: Set<() => void>
  load?: () => Promise<unknown>
  pending?: Promise<unknown>
  version: number
  stale: boolean
}

/// Memory only, owned by one signed-in session. Bank details, action responses
/// and realtime queues are deliberately not clients of this read cache.
export class QueryClient {
  private entries = new Map<string, Entry>()
  private readonly now: () => number
  constructor(now: () => number = Date.now) { this.now = now }

  private entry(key: string): Entry {
    let entry = this.entries.get(key)
    if (!entry) {
      if (this.entries.size >= 100) {
        // Drop an inactive result rather than retaining every filter ever used.
        const oldest = [...this.entries].find(([, e]) => !e.listeners.size && !e.pending)
        if (oldest) this.entries.delete(oldest[0])
      }
      entry = { snapshot: { data: undefined, error: null, fetching: false, updatedAt: 0 }, listeners: new Set(), version: 0, stale: true }
      this.entries.set(key, entry)
    }
    return entry
  }

  snapshot<T>(key: string): QuerySnapshot<T> {
    return this.entry(key).snapshot as QuerySnapshot<T>
  }

  subscribe(key: string, listener: () => void): () => void {
    const entry = this.entry(key)
    entry.listeners.add(listener)
    return () => { entry.listeners.delete(listener) }
  }

  private publish(entry: Entry, snapshot: QuerySnapshot<unknown>) {
    entry.snapshot = snapshot
    for (const listener of entry.listeners) listener()
  }

  fetch<T>(key: string, load: () => Promise<T>, force = false): Promise<T> {
    const entry = this.entry(key)
    entry.load = load
    if (entry.pending) return entry.pending as Promise<T>
    if (!force && !entry.stale && entry.snapshot.data !== undefined && entry.snapshot.error === null && this.now() - entry.snapshot.updatedAt < 30_000) {
      return Promise.resolve(entry.snapshot.data as T)
    }
    const version = entry.version
    const pending = Promise.resolve().then(load).then((data) => {
      if (entry.version === version) {
        entry.stale = false
        this.publish(entry, { data, error: null, fetching: false, updatedAt: this.now() })
      }
      return data
    }, (e: unknown) => {
      if (entry.version === version) {
        entry.stale = true
        this.publish(entry, { ...entry.snapshot, error: e instanceof Error ? e.message : String(e), fetching: false })
      }
      throw e
    }).finally(() => {
      if (entry.pending === pending) entry.pending = undefined
    })
    entry.pending = pending
    this.publish(entry, { ...entry.snapshot, error: null, fetching: true })
    return pending
  }

  refreshActive(force = false) {
    for (const [key, entry] of this.entries) {
      if (entry.listeners.size && entry.load) void this.fetch(key, entry.load, force).catch(() => {})
    }
  }

  invalidate(prefixes: readonly QueryKey[]) {
    const matches = prefixes.map((prefix) => JSON.stringify(prefix))
    for (const [key, entry] of this.entries) {
      if (!matches.some((prefix) => key === prefix || key.startsWith(prefix.slice(0, -1) + ','))) continue
      entry.version++
      entry.stale = true
      // A read started before a successful mutation is no longer an eligible
      // refresh. Detach it so the next read starts after the write; its version
      // guard prevents either its result or its error overwriting newer data.
      entry.pending = undefined
      if (entry.listeners.size && entry.load) {
        void this.fetch(key, entry.load, true).catch(() => {})
      } else {
        this.publish(entry, { ...entry.snapshot, fetching: false, updatedAt: 0 })
      }
    }
  }
}
