import { catalogRequest } from '@/shared/font-catalogs'
import { api } from '@/client/client-api'
import { readBoundedBody } from '@open-pencil/core/io/remote'

type FetchFunction = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const MAX_WEB_FONT_RESPONSE_BYTES = 8 * 1024 * 1024
const ALLOWED_WEB_FONT_HOSTS = new Set([
  'api.fontsource.org',
  'api.fontshare.com',
  'cdn.fontshare.com',
  'fonts.bunny.net',
  'cdn.jsdelivr.net',
  'fonts.gstatic.com'
])

export function createBrowserWebFontFetch(
  nativeFetch: typeof globalThis.fetch,
  origin = typeof process === 'undefined' ? globalThis.location.origin : ''
): FetchFunction {
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.origin === origin) return nativeFetch(request)
    const catalog = catalogRequest(url)
    if (catalog) return api(catalog, { signal: request.signal })
    if (url.protocol !== 'https:' || url.port || !ALLOWED_WEB_FONT_HOSTS.has(url.hostname)) {
      throw new Error(`Unsupported web font host: ${url.hostname}`)
    }

    const response = await nativeFetch(request, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
    const bytes = await readBoundedBody(response, MAX_WEB_FONT_RESPONSE_BYTES)
    const bounded = new Response(bytes, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    })
    Object.defineProperty(bounded, 'url', { value: response.url })
    return bounded
  }
}

export const browserWebFontFetch = createBrowserWebFontFetch(
  globalThis.fetch.bind(globalThis),
  typeof process === 'undefined' ? globalThis.location.origin : ''
)
