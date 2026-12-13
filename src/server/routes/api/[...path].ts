import { libraryRequest } from '../../pioneer/libraries'
import { defineHandler } from 'nitro'
import { readBoundedBody } from '@open-pencil/core/io/remote'
import { buildFigKiwi, loadFigDataCompressor } from '@open-pencil/kiwi/fig/container'
import { limit, maxTitleLength, type DocumentAction } from '../../../shared/documents'
import { catalogSource } from '../../../shared/font-catalogs'
import { remoteFig } from '../../remote-fig'
import { figmaImages } from '../../figma-images'
import { getDatabase } from '../../db/database'
import {
  createDocument, getDocumentContent, listDocuments, purgeDocument, requireDocument, updateDocument,
} from '../../db/documents'

import { accessIconPreferences, iconPreferences } from '../../pioneer/icon-preferences'
import { authenticateService, authenticateUser, RequestError } from '../../pioneer/auth'
import { broadcast, exportLiveFig, reconnectParticipants, withDocument } from '../../collaboration/room'

const failure = (message: string, status = 400) => Response.json({ message }, { status })
const versionConflict = () => failure('This design changed in another view.', 409)
const json = (value: unknown) => Response.json(value, { headers: { 'Cache-Control': 'no-store' } })
const documentPath = /^documents\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(\/content)?$/

function validTitle(title: string) {
  return title.length > 0 && title.length <= maxTitleLength && !title.includes('\0')
}

function invalidTitle() {
  return failure(`Enter a design name up to ${maxTitleLength} characters.`)
}

function parseDocumentAction(raw: Uint8Array): DocumentAction | Response {
  let operation: Record<string, unknown> | null
  try { operation = JSON.parse(new TextDecoder().decode(raw)) }
  catch { return failure('Invalid design action.') }
  if (!operation || typeof operation !== 'object') return failure('Invalid design action.')

  const { action } = operation
  switch (action) {
    case 'rename': {
      const title = typeof operation.title === 'string' ? operation.title.trim() : ''
      return validTitle(title) ? { action, title } : invalidTitle()
    }
    case 'star':
      return typeof operation.starred === 'boolean'
        ? { action, starred: operation.starred }
        : failure('Expected a starred status.')
    case 'duplicate':
    case 'trash':
    case 'restore':
      return { action }
    default:
      return failure('Unknown design action.')
  }
}

async function bytes(request: Request) {
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new RangeError('File exceeds 8 MiB.')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const buffer = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length }
  return buffer
}

export default defineHandler(async (event) => {
  const request = event.req
  const method = request.method
  const path = event.context.params?.path ?? ''
  const params = new URL(request.url).searchParams
  try {
    if (path === 'health' && method === 'GET') {
      await getDatabase(await authenticateService(request.headers))
      return json({ status: 'ok' })
    }
    if (path === 'mcp') return await (await import('../../mcp/handler')).handleMcp(request)
    const actor = await authenticateUser(request)
    if (path === 'libraries' || path === 'community-libraries')
      return await libraryRequest(request, actor, params, path === 'community-libraries')
    const catalog = catalogSource(path, params)
    if (catalog && method === 'GET') {
      // Ask for the WOFF2 stylesheet, independently of the user's WebView and request headers.
      const response = await fetch(catalog, {
        headers: { 'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 Chrome/121.0.0.0 Safari/537.36' },
        redirect: 'error', signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) return failure('Google Fonts catalog unavailable.', 502)
      return new Response(Uint8Array.from(await readBoundedBody(response, limit)), {
        headers: { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' },
      })
    }
    if (path === 'remote-fig' && method === 'POST') {
      const address = await readBoundedBody(new Response(request.body), 4096, {
        onExceeded: () => { throw new RequestError(400, 'The address is too long.') },
      })
      return await remoteFig(new TextDecoder().decode(address))
    }
    if (path === 'figma-images' && method === 'POST')
      return figmaImages(JSON.parse(new TextDecoder().decode(await bytes(request))))
    if (path === 'icon-preferences' && method === 'GET')
      return json(await accessIconPreferences(actor.directory, actor.userId))
    if (path === 'icon-preferences' && method === 'PATCH') {
      const patch = iconPreferences.partial().strict().safeParse(JSON.parse(new TextDecoder().decode(await bytes(request))))
      if (!patch.success) return failure('Invalid icon preferences.')
      return json(await accessIconPreferences(actor.directory, actor.userId, patch.data))
    }
    const db = await getDatabase(actor.directory)
    if (path === 'compress' && method === 'POST') {
      const raw = await bytes(request)
      const level = Number(params.get('level') ?? 3)
      if (![3, 9, 19].includes(level)) return failure('Invalid .fig compression level.')
      const schema = Number(params.get('schema'))
      const version = Number(params.get('version'))
      if (!Number.isSafeInteger(schema) || schema < 1 || schema >= raw.length ||
          !Number.isSafeInteger(version) || version < 1 || version > 65535) return failure('Invalid .fig compression request.')
      return new Response(Uint8Array.from(buildFigKiwi(raw.subarray(0, schema), raw.subarray(schema), version, await loadFigDataCompressor(level))))
    }
    if (path === 'documents' && method === 'GET') {
      return json(await listDocuments(db, actor.userId, params.get('includeTrash') === '1'))
    }
    if (path === 'documents' && method === 'POST') {
      const title = params.get('title')?.trim() ?? ''
      if (!validTitle(title)) return invalidTitle()
      const content = await bytes(request)
      return json(await createDocument(db, actor, title, content.length ? content : null))
    }

    const document = documentPath.exec(path)
    if (!document) return failure('Route not found.', 404)
    const [, id, suffix] = document
    if (suffix === '/content' && method === 'GET') {
      const snapshot = await withDocument(id, async () => {
        const info = await requireDocument(db, actor.userId, id)
        if (info.deletedAt) throw new RequestError(404, 'Design not found.')
        const content = await getDocumentContent(db, id)
        return { info, content }
      })
      const { info, content } = snapshot
      const headers = { ETag: `"${info.revision}"`, 'Cache-Control': 'no-store' }
      const fig = content.content ?? (content.updates.length ? await exportLiveFig(content.updates, info.title) : null)
      return fig ? new Response(Uint8Array.from(fig), { headers }) : new Response(null, { status: 204, headers })
    }
    if (!suffix && method === 'GET') return json(await requireDocument(db, actor.userId, id))
    const revision = Number(params.get('revision'))
    const validRevision = Number.isInteger(revision) && revision > 0 && revision <= 2_147_483_647
    if (suffix === '/content' && method === 'PUT') {
      const content = await bytes(request)
      if (content[0] !== 80 || content[1] !== 75) return failure('Expected a .fig file.')
      return await withDocument(id, async () => {
        const info = await requireDocument(db, actor.userId, id)
        if (info.deletedAt) return failure('Design not found.', 404)
        if (!validRevision) return versionConflict()
        const updated = await updateDocument(db, actor, info, revision, { action: 'save', content })
        return updated ? json(updated) : versionConflict()
      })
    }
    if (!suffix && method === 'DELETE') {
      return await withDocument(id, async () => {
        const info = await requireDocument(db, actor.userId, id)
        return validRevision && await purgeDocument(db, actor.userId, info, revision)
          ? new Response(null, { status: 204 })
          : versionConflict()
      })
    }
    if (!suffix && method === 'PATCH') {
      const change = parseDocumentAction(await bytes(request))
      if (change instanceof Response) return change
      return await withDocument(id, async () => {
        const info = await requireDocument(db, actor.userId, id)
        if (!validRevision) return versionConflict()
        const updated = await updateDocument(db, actor, info, revision, change)
        if (!updated) return versionConflict()
        if (change.action === 'trash') reconnectParticipants(id)
        if (change.action === 'rename') broadcast(id, { type: 'document', title: updated.title, revision: updated.revision, updatedAt: updated.updatedAt })
        return json(updated)
      })
    }
    return failure('Route not found.', 404)
  } catch (error) {
    if (error instanceof RequestError) return failure(error.message, error.status)
    if (error instanceof SyntaxError) return failure('Invalid JSON.')
    if (error instanceof RangeError) return failure(error.message, 413)
    console.error(error)
    return failure('Pioneer Design could not complete the request.', 500)
  }
})
