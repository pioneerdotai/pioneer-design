// Only stable IDs belong in a link. The current URL can include a temporary
// Pioneer grant, a bootstrap path or session parameters.
export function selectionLink(documentId: string, pageId: string, ids: Iterable<string>) {
  const hash = new URLSearchParams({ design: documentId, page: pageId })
  for (const id of ids) hash.append('layer', id)
  return new URL('/#' + hash, location.origin).href
}

export function linkedSelection() {
  const hash = new URLSearchParams(location.hash.slice(1))
  const documentId = hash.get('design')
  const pageId = hash.get('page')
  const ids = hash.getAll('layer')
  if (documentId && pageId && ids.length) return { documentId, pageId, ids }
}
