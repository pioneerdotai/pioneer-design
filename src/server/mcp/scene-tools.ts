import { executeAtomicTool } from '@open-pencil/core'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI, flushPendingComponentSync, flushPendingLayout, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { createCanvasKitRasterCodec, headlessRenderNodes } from '@open-pencil/core/io/formats/raster'
import { ALL_TOOLS, isAtomicTool, isToolExposed, parseToolArgs, toolChangesDocument, toolInputFor, type ToolDef } from '@open-pencil/core/tools'
import * as Y from 'yjs'
import { designIcons } from '../../shared/design-icons'
import { encodeUpdate } from '../../shared/collaboration'
import { requireDocument } from '../db/documents'
import type { Database } from '../db/database'
import { broadcast, liveUpdates, openLiveScene, persistLiveUpdate, publishAgent, withDocument } from '../collaboration/room'
import { RequestError, type Actor } from '../pioneer/auth'

const bundledIconTools = new Set(['search_icons', 'get_icons', 'insert_icon'])
export const sceneTools = ALL_TOOLS.filter(tool =>
  isToolExposed(tool, 'mcp') && tool.availability === 'default' &&
  (bundledIconTools.has(tool.name) ||
    tool.capabilities.every(capability => capability === 'document:read' || capability === 'document:write')) &&
  !/comment/.test(tool.name))

type View = { pageId: string; selection: string[]; viewport: { x: number; y: number; zoom: number } }
const views = new Map<string, View>()

export function runSceneTool(
  db: Database, actor: Actor, id: string, tool: ToolDef, pageId: string | undefined,
  input: unknown, signal: AbortSignal,
) {
  return withDocument(id, async () => {
    const writing = toolChangesDocument(tool)
    const info = await requireDocument(db, actor.userId, id)
    if (info.deletedAt) throw new RequestError(404, 'Design not found.')
    const args = parseToolArgs(tool.name, toolInputFor(tool, 'mcp'), input)
    const updates = await liveUpdates(db, info)
    const scene = openLiveScene(updates)
    const key = JSON.stringify([actor.userId, actor.agentId, id])
    const changes: Uint8Array[] = []
    try {
      scene.doc.on('update', (update, _origin, _doc, transaction) => {
        if (transaction.local) changes.push(update)
      })
      const { editor } = scene
      const figma = new FigmaAPI(editor.graph, { signal, fetch: () => Promise.reject(new Error('Use embedded image data.')) })
      figma.icons = designIcons
      figma.exportImage = (ids, options) => headlessRenderNodes(editor.graph, figma.currentPageId, ids, options)
      if (tool.name === 'diff_pixels') figma.rasterCodec = createCanvasKitRasterCodec(await getCanvasKit())
      const view = views.get(key)
      const page = (pageId ?? view?.pageId) ? figma.getNodeById((pageId ?? view?.pageId)!) : null
      if (pageId && page?.type !== 'PAGE') throw new RequestError(404, 'Design page not found.')
      if (page?.type === 'PAGE') {
        await figma.setCurrentPageAsync(page)
      }
      await editor.switchPage(figma.currentPage.id)
      if (view) {
        figma.viewport.center = { x: view.viewport.x, y: view.viewport.y }
        figma.viewport.zoom = view.viewport.zoom
        figma.currentPage.selection = view.selection
          .map(node => figma.getNodeById(node))
          .filter((node): node is FigmaNodeProxy => node !== null && node.parent !== null)
      }
      await tool.loadFonts(figma, args)
      signal.throwIfAborted()
      const result = await (isAtomicTool(tool)
        ? executeAtomicTool(editor, figma, tool, args, { signal })
        : tool.execute(figma, args))
      if (result && typeof result === 'object' && 'error' in result && typeof result.error === 'string')
        throw new RequestError(400, result.error)

      const selection = figma.currentPage.selection.map(node => node.id)
      const { x, y } = figma.viewport.center
      views.delete(key)
      views.set(key, { pageId: figma.currentPage.id, selection, viewport: { x, y, zoom: figma.viewport.zoom } })
      if (views.size > 500) views.delete(views.keys().next().value!)
      let revision = info.revision
      if (writing) {
        flushPendingComponentSync(editor.graph)
        flushPendingLayout(editor.graph)
        scene.flush()
        if (changes.length) {
          const delta = changes.length === 1 ? changes[0] : Y.mergeUpdates(changes)
          const updated = await persistLiveUpdate(db, info, actor, scene.doc, updates, delta)
          revision = updated.revision
          broadcast(id, { type: 'update', state: encodeUpdate(delta), revision, updatedAt: updated.updatedAt })
        }
      }
      const target = selection[0] ? editor.graph.getNode(selection[0]) : undefined
      publishAgent(id, actor, { pageId: figma.currentPage.id, x: target?.x ?? x, y: target?.y ?? y, selection })
      return { document_id: id, page_id: figma.currentPage.id, revision, result }
    } finally { scene.dispose() }
  })
}
