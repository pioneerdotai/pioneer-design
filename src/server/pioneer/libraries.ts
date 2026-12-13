import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { librarySummary, MAX_LIBRARY_REVISION_BYTES, type LibrarySummary } from '@open-pencil/core/library'
import { readBoundedBody } from '@open-pencil/core/io/remote'
import { decodeLibraryRevisionFile } from '../../shared/library-file'
import { withDocument } from '../collaboration/room'
import { getDatabase } from '../db/database'
import { requireDocument } from '../db/documents'
import { RequestError } from './auth'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
type Head = LibrarySummary & { documentId?: string; community?: boolean }
const community = 'https://cloud.openpencil.dev/api/community/'
const entry = z.object({
  libraryId: z.string(), revisionId: z.string(), name: z.string(), assetCount: z.number(),
  publishedAt: z.string(), documentId: z.uuid(), versionId: z.uuid(), available: z.boolean(),
  license: z.string().optional(),
})

async function gallery(path: string, limit = 1024 * 1024) {
  try {
    const response = await fetch(community + path, { redirect: 'error', signal: AbortSignal.timeout(30_000) })
    if (response.ok) return await readBoundedBody(response, limit)
  } catch { /* Offline documents can still use previously installed versions. */ }
  throw new RequestError(502, 'Community is unavailable. Try again when online.')
}

async function download(libraryId: string, revisionId: string) {
  if (!/^[\w.-]+$/.test(libraryId) || libraryId === '.' || libraryId === '..') throw new RequestError(400, 'Invalid library ID.')
  const metadata = await gallery('libraries/' + encodeURIComponent(libraryId) + '?' + new URLSearchParams({ revisionId }))
  const { library, checksum, byteSize } = z.object({ library: entry, checksum: z.string(), byteSize: z.number() })
    .parse(JSON.parse(new TextDecoder().decode(metadata)))
  if (library.libraryId !== libraryId || library.revisionId !== revisionId || byteSize > MAX_LIBRARY_REVISION_BYTES)
    throw new RequestError(422, 'Unexpected community revision.')
  const query = new URLSearchParams({ checksum, version: library.versionId })
  const bytes = await gallery(library.documentId + '/objects?' + query, MAX_LIBRARY_REVISION_BYTES)
  if (bytes.length !== byteSize || createHash('sha256').update(bytes).digest('base64') !== checksum)
    throw new RequestError(422, 'Community download was incomplete.')
  return bytes
}

async function atomic(path: string, data: string | Uint8Array) {
  const temp = path + '.' + randomUUID()
  try {
    await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
    await rename(temp, path)
  } finally { await rm(temp, { force: true }) }
}

async function head(path: string): Promise<Head | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}

// Revisions are immutable. Replace the index only after the entire revision is durable.
export async function libraryRequest(request: Request, actor: { directory: string; userId: string },
  params: URLSearchParams, external: boolean) {
  const root = join(actor.directory, 'libraries')
  const libraryId = params.get('libraryId')
  const revisionId = params.get('revisionId')
  const publishing = request.method === 'POST' && !external
  if (!publishing && request.method !== 'GET') throw new RequestError(405, 'Unsupported library operation.')
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (!libraryId && !publishing) {
    if (external) {
      const items = z.array(entry).parse(JSON.parse(new TextDecoder().decode(await gallery('libraries'))).libraries)
      return Response.json(items.filter(item => item.available).map(item => ({
        libraryId: item.libraryId, name: item.name, latestRevisionId: item.revisionId,
        assetCount: item.assetCount, publishedAt: item.publishedAt, community: true, license: item.license,
      })))
    }
    const paths = (await readdir(root)).filter(name => name.endsWith('.head'))
    return Response.json((await Promise.all(paths.map(name => head(join(root, name))))).filter(Boolean))
  }
  if (!libraryId || !revisionId) throw new RequestError(400, 'Specify a library and revision.')
  const key = join(root, hash(libraryId))
  const index = key + '.head'
  const file = key + '.' + hash(revisionId)
  const documentId = params.get('documentId') ?? ''
  if (publishing) {
    if (!z.uuid().safeParse(documentId).success) throw new RequestError(400, 'Choose a design to publish.')
    const doc = await requireDocument(await getDatabase(actor.directory), actor.userId, documentId)
    if (doc.deletedAt) throw new RequestError(404, 'Design not found.')
  } else {
    try { return new Response(await readFile(file)) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      if (!external) throw new RequestError(404, 'Library revision unavailable.')
    }
  }
  const bytes = publishing
    ? await readBoundedBody(new Response(request.body), MAX_LIBRARY_REVISION_BYTES)
    : await download(libraryId, revisionId)
  const { manifest } = await decodeLibraryRevisionFile(bytes, { libraryId, revisionId })
    .catch(() => { throw new RequestError(422, 'Invalid library revision.') })
  await withDocument(index, async () => {
    const previous = await head(index)
    if (previous && (external ? !previous.community : previous.documentId !== documentId))
      throw new RequestError(409, 'That library ID is already in use.')
    if (publishing && (previous?.latestRevisionId ?? null) !== (manifest.previousRevisionId ?? null))
      throw new RequestError(409, 'This library changed. Review the latest version before publishing.')
    await atomic(file, bytes)
    if (!previous || publishing || previous.publishedAt < manifest.publishedAt) {
      await atomic(index, JSON.stringify({ ...librarySummary(manifest), ...(publishing ? { documentId } : { community: true }) }))
    }
  })
  return publishing ? new Response(null, { status: 204 }) : new Response(Uint8Array.from(bytes))
}
