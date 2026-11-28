// A sandboxed Pioneer view may expose an accessor that throws on read.
// The SDK uses this store for UI preferences. Documents live on the service.
try {
  void window.localStorage
} catch {
  const entries = new Map<string, string>()
  const storage: Storage = {
    get length() { return entries.size },
    getItem(key) { return entries.get(String(key)) ?? null },
    setItem(key, value) { entries.set(String(key), String(value)) },
    removeItem(key) { entries.delete(String(key)) },
    key(index) { return [...entries.keys()][index] ?? null },
    clear() { entries.clear() },
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage })
}
