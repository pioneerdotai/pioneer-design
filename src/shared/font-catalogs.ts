// These public indexes and stylesheets do not consistently allow WebView origins.
// Only the family/axis selector is needed by Design. Never forward document text.
const endpoints = [
  { path: 'google-fonts', url: 'https://fonts.google.com/metadata/fonts', stylesheet: false },
  { path: 'google-symbols', url: 'https://fonts.google.com/metadata/icons?key=material_symbols&incomplete=true', stylesheet: false },
  { path: 'google-font-css', url: 'https://fonts.googleapis.com/css2', stylesheet: true },
  { path: 'google-icon-css', url: 'https://fonts.googleapis.com/icon', stylesheet: true },
]

export function catalogRequest(url: URL) {
  const entry = endpoints.find(item => item.url === (item.stylesheet ? url.origin + url.pathname : url.href))
  if (!entry) return
  if (!entry.stylesheet) return entry.path
  return entry.path + '?' + new URLSearchParams({ family: url.searchParams.get('family') ?? '' })
}

export function catalogSource(path: string, params: URLSearchParams) {
  const entry = endpoints.find(item => item.path === path)
  if (!entry) return
  const url = new URL(entry.url)
  if (entry.stylesheet) {
    const family = params.get('family')
    if (!family || family.length > 1024 || !/^[\p{L}\p{N} ._@,:;+-]+$/u.test(family)) return
    url.searchParams.set('family', family)
  }
  return url
}
