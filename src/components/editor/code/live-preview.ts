import { renderRoots } from '@open-pencil/core/design-jsx'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { reconcileRenderedLayers, type TreeNode } from '@open-pencil/design-jsx'
import { Fragment } from '@open-pencil/design-jsx/jsx-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { errorMessage } from '@open-pencil/std/errors'

import { convertDesignJSXRoots } from '@/components/editor/code/sandbox/convert'
import type { ComponentStyling } from '@open-pencil/dom-css/export'
import { renderHTML, insertHTML } from './dom-preview'
import type { EditorStore } from '@/components/editor/context/document-editor'

/** A layer rendered from an element written on `line`, with the element's runtime type. */
export type DesignJSXLayerLine = { line: number; type: string; nodeId: string }

export type PreviewResult = { ok: true; layers: DesignJSXLayerLine[] } | { ok: false; error: string }
export type CodeEditSession = {
  /** The layers the code describes; previews update them in place. */
  rootIds: string[]
  targetParentId: string
  origins: Vector[]
  fallbackOrigin: Vector
  pageId: string
  label: string
  /** Previews of one edit coalesce into a single undo step. */
  undoKey: string
}

let sessionCount = 0

function lockedSelectionError(store: EditorStore, ids: string[]): string | null {
  const selected = new Set(ids)
  for (const id of ids) {
    if (store.graph.closest(id, (node) => node.locked))
      return 'Unlock the selected layers before editing code.'
  }
  for (const node of store.graph.getAllNodes()) {
    if (node.locked && store.graph.closest(node.id, (item) => selected.has(item.id)))
      return 'Unlock the selected layers and their contents before editing code.'
  }
  return null
}

// Generation and reconciliation must pair the same layers even when the user
// selects siblings in reverse order.
export function codeSelection(store: EditorStore) {
  const nodes = [...store.state.selectedIds]
    .map((id) => store.graph.getNode(id))
    .filter((node) => node !== undefined)
  const parentId = nodes[0]?.parentId
  if (!parentId || nodes.length < 2 || nodes.some((node) => node.parentId !== parentId)) return nodes
  return store.graph.getChildren(parentId).filter((node) => store.state.selectedIds.has(node.id))
}

export function createCodeEditSession(
  store: EditorStore
): { ok: true; session: CodeEditSession } | { ok: false; error: string } {
  const selected = codeSelection(store)
  const parentIds = new Set(selected.map(({ parentId }) => parentId ?? store.state.currentPageId))
  if (parentIds.size > 1) {
    return { ok: false, error: 'Select layers with the same parent before editing code.' }
  }
  const first = selected.at(0)
  const targetParentId = first?.parentId ?? store.state.currentPageId
  const { width, height } = store.getViewportSize()
  return {
    ok: true,
    session: {
      rootIds: selected.map(({ id }) => id),
      targetParentId,
      origins: selected.map(({ x, y }) => ({ x, y })),
      fallbackOrigin: first ? { x: first.x, y: first.y } : store.screenToCanvas(width / 2, height / 2),
      pageId: store.state.currentPageId,
      label: selected.length ? 'Edit code' : 'Insert code',
      undoKey: `code-edit:${++sessionCount}`
    }
  }
}

export async function previewCode(
  store: EditorStore,
  session: CodeEditSession,
  source: string,
  htmlStyle: ComponentStyling | null,
  current: () => boolean
): Promise<PreviewResult> {
  try {
    let roots: TreeNode[] = []
    const html = htmlStyle ? await renderHTML(source, htmlStyle) : null
    if (!html) {
      const { evaluateDesignJSX } = await import('./sandbox/evaluate')
      const evaluated = await evaluateDesignJSX(source)
      if (!evaluated.ok) return evaluated
      roots = convertDesignJSXRoots(evaluated.roots, evaluated.lineOffset, evaluated.collections)
    }
    const selectionBefore = [...store.state.selectedIds]
    if (
      !current() ||
      store.state.currentPageId !== session.pageId ||
      session.rootIds.length !== selectionBefore.length ||
      session.rootIds.some(
        (id) =>
          !store.state.selectedIds.has(id) || store.graph.getNode(id)?.parentId !== session.targetParentId
      )
    )
      throw new Error('The selection changed. Select the layers again.')
    const siblings = store.graph.getNode(session.targetParentId)?.childIds ?? []
    const slots = session.rootIds.map((id) => siblings.indexOf(id))
    const nextSlot = slots.length ? slots[slots.length - 1] + 1 : siblings.length
    const locked = lockedSelectionError(store, session.rootIds)
    if (locked) throw new Error(locked)
    const layers: DesignJSXLayerLine[] = []
    const onNode = (tree: TreeNode, node: { id: string }) => {
      if (tree.source) layers.push({ line: tree.source.line, type: tree.type, nodeId: node.id })
    }
    const positions = roots.map((root, index) => {
      const origin = session.origins.at(index) ?? {
        x: session.fallbackOrigin.x + index * 24,
        y: session.fallbackOrigin.y + index * 24
      }
      // Code that places a root keeps it there; code that does not lands where the layer was.
      return {
        x: 'x' in root.props ? undefined : origin.x,
        y: 'y' in root.props ? undefined : origin.y
      }
    })
    // A preview that fails is rolled back with the selection it found.
    const { rootIds, ids } = await store.recordEditAsync(previewEdit(session), async () => {
      // One render, so roots reach each other: a connector joins a layer another root draws.
      const results = html
        ? insertHTML(store.graph, html, session)
        : await renderRoots(store.graph, Fragment({ children: roots }), {
            parentId: session.targetParentId,
            positions,
            onNode
          })
      const reconciled = reconcileRenderedLayers(
        store.graph,
        session.rootIds,
        results.map(({ id }) => id),
        results[0]?.keepChildrenIds
      )
      // A selection can skip siblings. Keep those siblings in their slots.
      for (const [index, id] of reconciled.rootIds.entries()) {
        const slot = slots[index] ?? nextSlot + index - slots.length
        if (store.graph.getNode(session.targetParentId)?.childIds[slot] !== id)
          store.graph.insertChildAt(id, session.targetParentId, slot)
      }
      computeAllLayouts(store.graph, store.state.currentPageId)
      if (!sameIds(selectionBefore, reconciled.rootIds)) store.select(reconciled.rootIds)
      return reconciled
    })
    session.rootIds = rootIds
    store.requestRender()
    return {
      ok: true,
      layers: layers.map((layer) => ({ ...layer, nodeId: ids.get(layer.nodeId) ?? layer.nodeId }))
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

/**
 * Applies canvas edits made while the code waited to render, which its preview drew over. They
 * came after the code, so they win, and join the edit's undo step. Layers the preview removed
 * are skipped.
 */
export function reapplyCanvasEdits(
  store: EditorStore,
  session: CodeEditSession,
  edits: ReadonlyMap<string, Partial<SceneNode>>
): void {
  const present = [...edits].filter(([id]) => store.graph.getNode(id))
  if (present.length === 0) return
  store.recordEdit(previewEdit(session), () => {
    for (const [id, changes] of present) store.graph.updateNode(id, changes)
    computeAllLayouts(store.graph, store.state.currentPageId)
  })
  store.requestRender()
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/**
 * One undo step per edit: consecutive previews of a session coalesce into the first one, and
 * undo and redo select what each side had selected.
 */
function previewEdit(session: CodeEditSession) {
  return {
    label: session.label,
    coalesceKey: session.undoKey,
    selection: 'restore'
  } as const
}

/** Never restore a whole page over a collaborator or undo a later canvas edit. */
export function resetCodePreview(store: EditorStore, session: CodeEditSession) {
  if (store.undo.peekUndo()?.coalesceKey === session.undoKey) store.undoAction()
}
