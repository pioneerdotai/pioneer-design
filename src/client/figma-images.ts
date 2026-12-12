import { maxUpdateBytes } from '../shared/collaboration'
import { api } from './client-api'

export async function fetchFigmaImages(fileKey: string, hashes: string[], signal: AbortSignal) {
  const images = new Map<string, Uint8Array>()
  if (!fileKey || fileKey === 'openpencil') return images
  // All the downloaded bytes travel in a single Yjs update. Leave room for
  // the layer edit and protocol overhead if changes are combined in transit.
  let remaining = maxUpdateBytes / 2
  const unique = [...new Set(hashes)]
  for (let i = 0; i < unique.length && !signal.aborted; i += 4) {
    const batch = unique.slice(i, i + 4)
    try {
      const response = await api('figma-images', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileKey, hashes: batch }),
      })
      const form = await response.formData()
      for (const hash of batch) {
        const file = form.get(hash)
        if (!(file instanceof Blob) || file.size > remaining) continue
        images.set(hash, new Uint8Array(await file.arrayBuffer()))
        remaining -= file.size
        if (!remaining) return images
      }
    } catch {
      // Core reports missing images with a single notification for the whole paste.
      break
    }
  }
  return images
}
