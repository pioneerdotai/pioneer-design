import { reactive, readonly } from 'vue'
import { api } from './client-api'

/** A view-local mirror of preferences persisted by the app backend in Pioneer APP_DATA. */
export function usePioneerStorage<T extends object>(resource: string, defaults: T) {
  const values = reactive({ ...defaults }) as T
  const changed = new Set<keyof T>()
  let loading: Promise<void> | undefined
  let writes = Promise.resolve()

  function load() {
    loading ??= api(resource).then(async response => {
      const saved: T = await response.json()
      for (const key of Object.keys(defaults) as Array<keyof T>) {
        if (!changed.has(key)) values[key] = saved[key]
      }
    }).catch(() => { loading = undefined })
    return loading
  }

  function set<K extends keyof T>(key: K, value: T[K]) {
    if (Object.is(values[key], value)) return
    values[key] = value
    changed.add(key)
    const body = JSON.stringify({ [key]: value })
    writes = writes.then(async () => {
      await api(resource, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })
    }).catch(() => {})
  }

  return { values: readonly(values), load, set }
}
