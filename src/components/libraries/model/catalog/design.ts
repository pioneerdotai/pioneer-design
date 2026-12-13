import { createLibraryRevision, type LibraryCatalog, type LibrarySummary, type PublishLibraryInput } from '@open-pencil/core/library'
import { api } from '@/client/client-api'
import { decodeLibraryRevisionFile, encodeLibraryRevisionFile } from '@/shared/library-file'

type Item = LibrarySummary & { documentId?: string; community?: boolean }

/** Community discovery is explicit. An installed revision stays available in APP_DATA. */
export class DesignCatalog implements LibraryCatalog {
  constructor(readonly documentId: string) {}
  private gallery: Item[] = []
  communityLibraryIds = new Set<string>()

  async browseCommunity() {
    this.gallery = await (await api('community-libraries')).json()
  }

  async listLibraries(): Promise<Item[]> {
    const stored: Item[] = await (await api('libraries')).json()
    const byId = new Map(stored.map(item => [item.libraryId, item]))
    for (const item of this.gallery) {
      if (!byId.has(item.libraryId) || byId.get(item.libraryId)?.community) byId.set(item.libraryId, item)
    }
    const items = [...byId.values()]
    this.communityLibraryIds = new Set(items.filter(item => item.community).map(item => item.libraryId))
    return items
  }

  async publicationState(id: string) {
    const item = (await this.listLibraries()).find(item => item.libraryId === id)
    if (!item) return { owner: 'none' }
    return { owner: item.documentId === this.documentId ? 'self' : 'other', revisionId: item.latestRevisionId }
  }

  async getRevision(libraryId: string, revisionId?: string) {
    const version = revisionId ?? (await this.listLibraries()).find(item => item.libraryId === libraryId)?.latestRevisionId
    if (!version) throw new Error('Unknown library')
    const route = this.communityLibraryIds.has(libraryId) ? 'community-libraries' : 'libraries'
    const response = await api(route + '?' + new URLSearchParams({ libraryId, revisionId: version }))
    return decodeLibraryRevisionFile(new Uint8Array(await response.arrayBuffer()), { libraryId, revisionId: version })
  }

  async publishRevision(input: PublishLibraryInput) {
    const revision = await createLibraryRevision(input)
    const { libraryId, revisionId } = revision.manifest
    const query = new URLSearchParams({ libraryId, revisionId, documentId: this.documentId })
    await api('libraries?' + query, { method: 'POST', body: Uint8Array.from(encodeLibraryRevisionFile(revision)) })
    return revision
  }
}
