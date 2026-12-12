import { renderExportPreview } from '@/client/export/design-export'
import type { Editor } from '@open-pencil/core'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { nodeToXPath } from '@open-pencil/core/xpath'
import { figmaClipboardPayload } from '@open-pencil/fig/clipboard'
import { IMPORTABLE_RASTER_TYPES } from '@open-pencil/scene-graph/images'
import { filterCanvasFiles } from '@open-pencil/vue/canvas/drop'

type Payload = Awaited<ReturnType<Editor['prepareCopy']>>
export type Contents = { html: string; text: string; files: File[] }
export type Format = 'text' | 'svg' | 'png' | 'jsx' | 'markdown' | 'id' | 'xpath'

// Preserve the original tree (including local component and variable references)
// across document switches. Never substitute it for a failed or different read.
let lastCopy: Payload | undefined
export function designData(html: string) {
  const key = figmaClipboardPayload(html)
  if (!key) return null
  const last = lastCopy && figmaClipboardPayload(lastCopy.html)
  return { snapshot: last?.meta === key.meta && last.buffer === key.buffer ? lastCopy?.snapshot : undefined }
}

async function write(items: Record<string, Promise<Blob>>) {
  // WebKit needs the write in the original gesture, before rendering or encoding.
  // Observe rendering failures even if the browser refuses the item immediately.
  const preparing = Promise.all(Object.values(items))
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
      throw new Error('This browser cannot copy rich clipboard data.')
    await Promise.all([navigator.clipboard.write([new ClipboardItem(items)]), preparing])
  } catch (error) {
    void preparing.catch(() => {})
    throw error
  }
}

function textBlob(value: string | null, type = 'text/plain') {
  if (!value) throw new Error('The selection has no content in this format.')
  return new Blob([value], { type })
}

export async function copyLayers(editor: Editor, properties: boolean) {
  const prepared = editor.prepareCopy({ properties })
  const [payload] = await Promise.all([prepared, write({
    'text/html': prepared.then(value => textBlob(value.html, 'text/html')),
    'text/plain': prepared.then(value => new Blob([value.plainText], { type: 'text/plain' })),
  })])
  lastCopy = payload
}

export function copyAs(editor: Editor, format: Format) {
  const ids = [...editor.state.selectedIds]
  if (format === 'png') {
    const png = renderExportPreview(editor, ids, 2).then(bytes => {
      if (!bytes) throw new Error('Could not render the selection.')
      return new Blob([Uint8Array.from(bytes)], { type: 'image/png' })
    })
    return write({ 'image/png': png })
  }
  const content = async () => {
    switch (format) {
      case 'text': return editor.copySelectionAsText(ids)
      case 'svg': return editor.copySelectionAsSVG(ids)
      case 'jsx': return editor.copySelectionAsJSX(ids)
      case 'markdown': {
        const sources = ids.map(id => readSpecMarkdown(editor.graph, editor.graph.getNode(id)!))
        return (await Promise.all(sources)).join('\n')
      }
      case 'id': return ids.join(', ')
      case 'xpath': return ids.map(id => nodeToXPath(editor.graph, id)).filter(Boolean).join('\n')
    }
  }
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return content().then(value => {
      if (!value || !navigator.clipboard?.writeText) throw new Error('Could not copy text.')
      return navigator.clipboard.writeText(value)
    })
  }
  return write({ 'text/plain': content().then(value => textBlob(value)) })
}

// DataTransfer becomes unreadable as soon as the paste event returns.
export function readContents(event?: ClipboardEvent): Promise<Contents> {
  const data = event?.clipboardData
  if (data) {
    const files = filterCanvasFiles(data.files)
    const html = data.getData('text/html')
    const text = data.getData('image/svg+xml') || data.getData('text/plain')
    if (files.length || html || text) return Promise.resolve({ files, html, text })
  }
  // WebKitGTK can expose a PNG only through read() inside the native paste.
  // Menu commands also come here. Start one read synchronously for all formats.
  return readSystemClipboard()
}

async function readSystemClipboard(): Promise<Contents> {
  const clipboard = navigator.clipboard
  if (!clipboard?.read) {
    if (clipboard?.readText) return { html: '', text: await clipboard.readText(), files: [] }
    throw new Error('Clipboard access is unavailable. Use the system Paste command.')
  }
  const contents: Contents = { html: '', text: '', files: [] }
  for (const item of await clipboard.read()) {
    const image = item.types.find(type => type === 'image/svg+xml') ?? item.types.find(type => IMPORTABLE_RASTER_TYPES.has(type))
    const types = ['text/html', 'text/plain', image].filter((type): type is string => !!type && item.types.includes(type))
    await Promise.all(types.map(async type => {
      const blob = await item.getType(type)
      if (type === 'text/html') contents.html ||= await blob.text()
      else if (type === 'text/plain') contents.text ||= await blob.text()
      else contents.files.push(new File([blob], 'Clipboard.' + type.split('/')[1].split('+')[0], { type }))
    }))
  }
  return contents
}
