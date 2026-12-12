import type { Editor } from '@open-pencil/core'
import { isSVGMarkup } from '@open-pencil/core/io/formats/svg'
import { detectMermaidDiagram } from '@open-pencil/mermaid'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'
import { messageStores } from '@open-pencil/vue/i18n'
import { designData, readContents } from './system'
import { pasteWeb, type LayerOffer } from './web'

export type PasteMode = 'paste' | 'replace' | 'layers' | 'pasteProperties'

export function captureTarget(editor: Editor) {
  const { currentPageId, enteredContainerId, selectedIds } = editor.state
  const ids = [...selectedIds]
  return () => currentPageId === editor.state.currentPageId && enteredContainerId === editor.state.enteredContainerId &&
    ids.length === editor.state.selectedIds.size && ids.every(id => editor.state.selectedIds.has(id) && editor.graph.getNode(id))
}

function insertionPoint(editor: Editor) {
  const { cursorCanvasX: x, cursorCanvasY: y } = editor.state
  if (x != null && y != null) return { x, y }
  const { width, height } = editor.getViewportSize()
  return editor.screenToCanvas(width / 2, height / 2)
}

export async function paste(editor: Editor, mode: PasteMode, active: () => boolean,
  offer: (action: LayerOffer) => void, here?: Vector, event?: ClipboardEvent) {
  const target = captureTarget(editor)
  const point = here ?? insertionPoint(editor)
  const contents = await readContents(event)
  if (!active() || !target()) return
  const { html, text, files } = contents

  // A design payload can also carry a flattened bitmap preview.
  const design = designData(html)
  if (mode === 'pasteProperties' || mode === 'replace') {
    if (!design) throw new Error('Copy a design layer first.')
    if (!editor.state.selectedIds.size) return
  }
  if (design) {
    const { snapshot } = design
    if (mode === 'pasteProperties') {
      if (snapshot) await editor.pastePropertiesFromSnapshot(snapshot)
      else await editor.pastePropertiesFromHTML(html)
      return
    }
    const options = { replaceSelection: mode === 'replace' }
    // Ordinary paste preserves the source position. Only Paste here supplies a point.
    if (snapshot) await editor.pasteSnapshot(snapshot, here, options)
    else await editor.pasteFromHTML(html, here, options)
    return
  }

  if (mode === 'layers') return pasteWeb(editor, contents, point, true, () => active() && target(), offer)
  const { x, y } = point
  if (isSVGMarkup(text) && await editor.pasteSVG(text, x, y)) return
  if (!active() || !target()) return
  if (files.length && await editor.placeFiles(files, x, y)) return
  if (!active() || !target()) return
  if (/\sdata-figspec-root-guid=["']/i.test(html) && text.trim() && text.length <= MAX_SPEC_SOURCE_LENGTH) {
    try {
      await editor.placeSpecMarkdown(editor.state.currentPageId, point, text)
      return
    } catch {
      if (!active() || !target()) return
    }
  }
  if (detectMermaidDiagram(text)) {
    try {
      if (await editor.pasteMermaid(text, x, y)) return
    } catch (cause) {
      const error = cause instanceof Error ? cause.message.split('\n')[0] : ''
      throw new Error(messageStores.files.get().mermaidPasteFailed({ error }))
    }
  }
  if (active() && target()) await pasteWeb(editor, contents, point, false, active, offer)
}
