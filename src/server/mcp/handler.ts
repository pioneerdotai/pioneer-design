import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { toolChangesDocument, toolInputFor, toolJSONSchema } from '@open-pencil/core/tools'
import { z } from 'zod'
import { documentIdPattern, maxTitleLength } from '../../shared/documents'
import { encodeUpdate } from '../../shared/collaboration'
import { getDatabase, type Database } from '../db/database'
import { createDocument, getDocumentContent, listDocuments, listRevisions, purgeDocument, requireDocument, updateDocument } from '../db/documents'
import { broadcast, exportLiveFig, liveUpdates, reconnectParticipants, withDocument } from '../collaboration/room'
import { authenticateAgent, authenticateService, RequestError, type Actor } from '../pioneer/auth'
import { runSceneTool, sceneTools } from './scene-tools'

const id = z.string().regex(documentIdPattern)
const title = z.string().trim().min(1).max(maxTitleLength).refine(value => !value.includes('\0'))
const target = z.object({ document_id: id })
const empty = z.object({})
const docTools = new Map<string, {
  description: string; schema: z.ZodObject;
  run: (input: unknown, db: Database, actor: Actor) => Promise<unknown>;
}>()

function register<S extends z.ZodObject>(
  name: string, description: string, schema: S,
  run: (input: z.infer<S>, db: Database, actor: Actor) => Promise<unknown>,
) {
  docTools.set(name, { description, schema, run: (input, db, actor) => run(schema.parse(input), db, actor) })
}

register('list_designs', 'List workspace designs. The owner field is the Pioneer user ID.', empty.extend({
  include_trash: z.boolean().optional(),
}), ({ include_trash }, db, actor) => listDocuments(db, actor.userId, include_trash ?? false))

register('create_design', 'Create a blank Pioneer design owned by the current Pioneer user. Use the returned id with scene tools.',
  z.object({ title }), ({ title }, db, actor) => createDocument(db, actor, title, null))

register('get_design', 'Read metadata and the whether the current user can permanently delete the design.', target,
  ({ document_id }, db, actor) => requireDocument(db, actor.userId, document_id))

register('get_design_history', 'List the last 100 saved edits with their Pioneer user and agent IDs.', target,
  async ({ document_id }, db, actor) => {
    await requireDocument(db, actor.userId, document_id)
    return listRevisions(db, document_id)
  })

register('star_design', 'Set the design starred status.', target.extend({ starred: z.boolean() }),
  ({ document_id, starred }, db, actor) => withDocument(document_id, async () => {
    const info = await requireDocument(db, actor.userId, document_id)
    const updated = await updateDocument(db, actor, info, info.revision, { action: 'star', starred })
    if (!updated) throw new RequestError(409, 'Design cannot be starred.')
    return updated
  }))

register('import_fig', 'Create a design from base64-encoded .fig bytes.', z.object({
  title, content: z.base64().max(11_184_812),
}), async ({ title, content }, db, actor) => {
  const binary = Buffer.from(content, 'base64')
  if (binary.length > 8 * 1024 * 1024 || binary.toString('ascii', 0, 2) !== 'PK') throw new RequestError(400, 'Expected a .fig file up to 8 MiB.')
  // Validate before publishing the file to the library.
  const { parseFigFile } = await import('@open-pencil/core/io/formats/fig')
  await parseFigFile(Uint8Array.from(binary).buffer)
  return createDocument(db, actor, title, binary)
})

register('export_fig', 'Export the current collaborative design as base64 .fig bytes.', target,
  ({ document_id }, db, actor) => withDocument(document_id, async () => {
    const info = await requireDocument(db, actor.userId, document_id)
    if (info.deletedAt) throw new RequestError(404, 'Design not found.')
    const content = await getDocumentContent(db, document_id)
    const fig = content.content ?? await exportLiveFig(content.updates.length ? content.updates : await liveUpdates(db, info), info.title)
    return { document_id, filename: info.title + '.fig', content: encodeUpdate(fig) }
  }))

register('rename_design', 'Rename a design.', target.extend({ title }), ({ document_id, title }, db, actor) =>
  withDocument(document_id, async () => {
    const info = await requireDocument(db, actor.userId, document_id)
    const updated = await updateDocument(db, actor, info, info.revision, { action: 'rename', title })
    if (!updated) throw new RequestError(409, 'Design cannot be renamed.')
    broadcast(document_id, { type: 'document', title, revision: updated.revision, updatedAt: updated.updatedAt })
    return updated
  }))

for (const action of ['duplicate', 'trash', 'restore'] as const) {
  register(action + '_design', (action === 'duplicate' ? 'Duplicate' : action === 'trash' ? 'Move to trash' : 'Restore') + ' a design.', target,
    ({ document_id }, db, actor) => withDocument(document_id, async () => {
      const info = await requireDocument(db, actor.userId, document_id)
      const updated = await updateDocument(db, actor, info, info.revision, { action })
      if (!updated) throw new RequestError(409, 'Design is in the wrong state for this action.')
      if (action === 'trash') reconnectParticipants(document_id)
      return updated
    }))
}

register('purge_design', 'Permanently delete a trashed design owned by the current Pioneer user.', target,
  ({ document_id }, db, actor) => withDocument(document_id, async () => {
    const info = await requireDocument(db, actor.userId, document_id)
    if (!await purgeDocument(db, actor.userId, info, info.revision)) throw new RequestError(409, 'Move the design to trash first.')
    return { ok: true }
  }))

const native = new Map(sceneTools.map(tool => [tool.name, tool]))
const tools: Tool[] = [
  ...Array.from(docTools, ([name, tool]) => ({
    name, description: tool.description,
    inputSchema: z.toJSONSchema(tool.schema, { io: 'input', unrepresentable: 'any' }) as Tool['inputSchema'],
  })),
  ...sceneTools.map(tool => {
    const schema = toolJSONSchema(toolInputFor(tool, 'mcp'), { typeMode: 'input', errorMode: 'ignore' }) as Tool['inputSchema']
    const properties = { ...schema.properties }
    if (tool.name.startsWith('export_')) delete properties.path
    return {
      name: tool.name, description: tool.description, annotations: { readOnlyHint: !toolChangesDocument(tool) },
      inputSchema: {
        ...schema, type: 'object' as const,
        properties: {
          document_id: { type: 'string', description: 'Pioneer Design document ID.' },
          page_id: { type: 'string', description: 'Optional OpenPencil page ID.' },
          ...properties,
        },
        required: ['document_id', ...(schema.required ?? [])],
      },
    }
  }),
]

export async function handleMcp(request: Request) {
  await authenticateService(request.headers)
  const server = new Server({ name: 'pioneer-design', version: '0.1.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      const actor = await authenticateAgent(request)
      const db = await getDatabase(actor.directory)
      const input = params.arguments ?? {}
      const documentTool = docTools.get(params.name)
      const sceneTool = native.get(params.name)
      let result: unknown
      if (documentTool) result = await documentTool.run(input, db, actor)
      else if (sceneTool) {
        const { document_id, page_id, ...args } = input
        const output = await runSceneTool(db, actor, id.parse(document_id), sceneTool, z.string().optional().parse(page_id), args, request.signal)
        const image = output.result as { base64?: string; mimeType?: string } | null
        if (image?.base64 && image.mimeType?.startsWith('image/')) {
          const { base64, ...metadata } = image
          const summary = { ...output, result: metadata }
          return {
            content: [
              { type: 'image' as const, data: base64, mimeType: image.mimeType },
              { type: 'text' as const, text: JSON.stringify(summary) },
            ],
            structuredContent: { result: summary },
          }
        }
        result = output
      } else throw new RequestError(404, 'Unknown design tool.')
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result ?? null) }],
        structuredContent: { result: result ?? null },
      }
    } catch (error) {
      return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'Design tool failed.' }] }
    }
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  try { return await transport.handleRequest(request) }
  finally { await server.close() }
}
