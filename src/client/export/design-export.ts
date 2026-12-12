import type { Editor } from '@open-pencil/core'
import { BUILTIN_IO_FORMATS, IORegistry, type ExportTarget } from '@open-pencil/core/io'
import { headlessRenderNodes, renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { bundleExportFiles } from './zip'

interface ExportRequest {
  target: ExportTarget
  formatId: string
  options: { scale: number }
}

const registry = new IORegistry(BUILTIN_IO_FORMATS)

export function exportName(name: string) {
  return name.replace(/[\\/\p{Cc}]/gu, '_')
}

export function download(bytes: Uint8Array, fileName: string, mimeType: string) {
  if (window.top !== window) throw new Error('Open the browser view to download this file.')
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: mimeType }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function exportTargets(editor: Editor, requests: ExportRequest[]) {
  if (requests.length === 0) return
  await editor.renderer?.whenFontsLoaded()
  const files = []
  for (const { target, formatId, options } of requests) {
    const format = registry.getFormat(formatId)
    if (!format) throw new Error(`Unknown export format: ${formatId}`)
    const renderer = editor.renderer
    const context = renderer?.fontsLoaded ? { canvasKit: renderer.ck, renderer } : undefined
    const scale = format.exportOptions?.scale ? options.scale : undefined
    const result = await registry.exportContent(formatId, { graph: editor.graph, target },
      scale === undefined ? undefined : { scale }, context)
    const id = target.scope === 'node' ? target.nodeId : target.scope === 'page' ? target.pageId : null
    const name = exportName((id && editor.graph.getNode(id)?.name) || 'Export')
    const fileName = `${name}${scale === undefined ? '' : `@${scale}x`}.${result.extension}`
    const bytes = typeof result.data === 'string'
      ? new TextEncoder().encode(result.data)
      : new Uint8Array(result.data)
    files.push({ bytes, fileName, mimeType: result.mimeType })
  }

  if (files.length === 1 && files[0]) {
    const { bytes, fileName, mimeType } = files[0]
    download(bytes, fileName, mimeType)
  } else {
    download(bundleExportFiles(files), 'Export.zip', 'application/zip')
  }
}

export async function renderExportPreview(editor: Editor, ids: string[], scale: number, pageId = editor.state.currentPageId) {
  const options = { scale, format: 'PNG' as const }
  await editor.renderer?.whenFontsLoaded()
  const renderer = editor.renderer
  if (!renderer?.fontsLoaded) return headlessRenderNodes(editor.graph, pageId, ids, options)
  return renderNodesToImage(renderer.ck, renderer, editor.graph, pageId, ids, options)
}
