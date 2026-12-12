import { readBoundedBody } from '@open-pencil/core/io/remote'
import { computeImageHash, imageHeader } from '@open-pencil/scene-graph/images'
import { z } from 'zod'
import { limit } from '../shared/documents'

const requestSchema = z.object({
  fileKey: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  hashes: z.array(z.string().regex(/^[a-f0-9]{40}$/i)).min(1).max(4),
})

// Only Figma supplies download URLs. Never forward the App request's headers,
// cookies or identity, and never follow redirects to a different destination.
function imageURL(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  if (url.hostname.endsWith('.figma.com') || url.hostname.endsWith('.figmausercontent.com')) return url
  if (/^figma-alpha-api\.s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(url.hostname)) return url
  if (/^s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(url.hostname) && url.pathname.startsWith('/figma-alpha-api/')) return url
}

// The clipboard often contains just SHA-1 references. Ask Figma for those
// pictures from the app server, since the webview cannot read cross-origin responses.
export async function figmaImages(input: unknown, fetcher = fetch) {
  const request = requestSchema.safeParse(input)
  if (!request.success) return new Response(null, { status: 400 })
  const { fileKey, hashes } = request.data
  const signal = AbortSignal.timeout(15_000)
  const images = new FormData()
  try {
    const result = await fetcher(`https://www.figma.com/file/${fileKey}/image/batch`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha1s: hashes, needs_compressed_textures: false }),
      signal, redirect: 'error',
    })
    if (!result.ok) return new Response(null, { status: 502 })
    const body = JSON.parse(new TextDecoder().decode(await readBoundedBody(result, 128 * 1024)))
    const urls = body?.meta?.s3_urls
    if (body?.error || !urls || typeof urls !== 'object') return new Response(null, { status: 502 })
    // Keep the rest of a paste usable if an individual link expired.
    await Promise.allSettled([...new Set(hashes)].map(async hash => {
      const url = imageURL(urls[hash])
      if (!url) return
      const response = await fetcher(url, { signal, redirect: 'error' })
      if (!response.ok) return
      const data = await readBoundedBody(response, limit)
      if (computeImageHash(data) !== hash.toLowerCase() || !imageHeader(data)) return
      images.append(hash, new Blob([data]), hash)
    }))
  } catch {
    return new Response(null, { status: 502 })
  }
  return new Response(images, { headers: { 'Cache-Control': 'no-store' } })
}
