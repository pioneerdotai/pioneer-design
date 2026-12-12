import { expect, test } from 'bun:test'
import { createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { paste, type PasteMode } from '../src/components/editor/clipboard/paste'
import { readContents } from '../src/components/editor/clipboard/system'
import { figmaImages } from '../src/server/figma-images'

// These events carry their own data and never read the machine's clipboard.
function eventFor(html: string, text = '', files: File[] = []) {
  return { clipboardData: {
    files,
    getData: (type: string) => type === 'text/html' ? html : type === 'text/plain' ? text : '',
  } } as unknown as ClipboardEvent
}

function insert(editor: Editor, event: ClipboardEvent, mode: PasteMode = 'paste', here?: { x: number; y: number }) {
  return paste(editor, mode, () => true, () => {}, here, event)
}

test('paste reads the native event before the webview clears it', async () => {
  const event = eventFor('<b>One</b>', 'One')
  const read = readContents(event)
  event.clipboardData!.getData = () => ''
  expect(await read).toEqual({ html: '<b>One</b>', text: 'One', files: [] })
})

test('a copied tree beats its bitmap preview and lands at the canvas point in a different document', async () => {
  const source = createEditor({ graph: new SceneGraph() })
  const dest = createEditor({ graph: new SceneGraph() })
  try {
    const group = source.graph.createNode('FRAME', source.state.currentPageId, { width: 80, height: 40 })
    source.graph.createNode('RECTANGLE', group.id, { name: 'Nested', cornerRadius: 8, width: 20, height: 20 })
    source.select([group.id])
    const { html, plainText } = await source.prepareCopy()
    const frame = dest.graph.createNode('FRAME', dest.state.currentPageId, { x: 50, y: 100, width: 400, height: 400 })
    dest.select([frame.id])
    const preview = new File(['preview'], 'preview.png', { type: 'image/png' })
    await insert(dest, eventFor(html, plainText, [preview]), 'paste', { x: 200, y: 250 })
    const [placed] = dest.graph.getChildren(frame.id)
    expect(placed).toMatchObject({ type: 'FRAME', x: 110, y: 130 })
    expect(dest.graph.getChildren(placed.id)[0]).toMatchObject({ name: 'Nested', cornerRadius: 8 })
    dest.undoAction()
    expect(dest.graph.getChildren(frame.id)).toHaveLength(0)
  } finally {
    source.dispose()
    dest.dispose()
  }
})

test('property paste changes appearance only and replacement restores the original on undo', async () => {
  const editor = createEditor({ graph: new SceneGraph() })
  try {
    const page = editor.state.currentPageId
    const source = editor.graph.createNode('RECTANGLE', page, { name: 'Source', cornerRadius: 12, opacity: 0.5 })
    const dest = editor.graph.createNode('RECTANGLE', page, { name: 'Dest', x: 120, y: 50, width: 90, cornerRadius: 0 })
    editor.select([source.id])
    const props = await editor.prepareCopy({ properties: true })
    const layers = await editor.prepareCopy()
    editor.select([dest.id])
    await insert(editor, eventFor(props.html))
    expect(editor.graph.getChildren(page)).toHaveLength(2)
    await insert(editor, eventFor(props.html), 'pasteProperties')
    expect(editor.graph.getNode(dest.id)).toMatchObject({ name: 'Dest', x: 120, width: 90, cornerRadius: 12, opacity: 0.5 })
    editor.undoAction()
    expect(editor.graph.getNode(dest.id)?.cornerRadius).toBe(0)
    editor.select([dest.id])
    await insert(editor, eventFor(layers.html), 'replace')
    expect(editor.graph.getNode(dest.id)).toBeFalsy()
    expect(editor.getSelectedNode()).toMatchObject({ x: 120, y: 50, name: 'Source' })
    editor.undoAction()
    expect(editor.graph.getNode(dest.id)?.name).toBe('Dest')
  } finally {
    editor.dispose()
  }
})

test('changing selection during a read cancels replacement', async () => {
  const editor = createEditor({ graph: new SceneGraph() })
  try {
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId)
    editor.select([node.id])
    const { html } = await editor.prepareCopy()
    const pending = insert(editor, eventFor(html), 'replace')
    editor.clearSelection()
    await pending
    expect(editor.graph.getChildren(editor.state.currentPageId).map(n => n.id)).toEqual([node.id])
  } finally {
    editor.dispose()
  }
})

test('a second paste reads the event immediately but waits for diagram layout before editing', async () => {
  let finish!: () => void
  let start!: () => void
  const layout = new Promise<void>(resolve => { finish = resolve })
  const started = new Promise<void>(resolve => { start = resolve })
  const selectedIds = new Set<string>()
  const editor = {
    state: { currentPageId: 'page', selectedIds },
    graph: { getNode: (id: string) => ({ id }) },
    async pasteMermaid() {
      start()
      await layout
      selectedIds.add('diagram')
      return true
    },
    async pasteText(text: string) {
      selectedIds.clear()
      selectedIds.add(text)
    },
  } as unknown as Editor
  const point = { x: 0, y: 0 }
  const first = insert(editor, eventFor('', 'flowchart TD\nA --> B'), 'paste', point)
  await started
  const event = eventFor('', 'Next')
  const second = insert(editor, event, 'paste', point)
  event.clipboardData!.getData = () => ''
  finish()
  await Promise.all([first, second])
  expect([...selectedIds]).toEqual(['Next'])
})

test('Figma resolves only matching image bytes from approved hosts', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const valid = computeImageHash(png)
  const stale = 'a'.repeat(40)
  const invalid = 'b'.repeat(40)
  const urls = {
    [valid]: 'https://s3-alpha.figma.com/one',
    [stale]: 'https://s3-alpha.figma.com/two',
    [invalid]: 'https://example.org/three',
  }
  const downloads: string[] = []
  const fetcher = async (input: RequestInfo | URL) => {
    if (String(input) === 'https://www.figma.com/file/fixture/image/batch')
      return Response.json({ meta: { s3_urls: urls } })
    downloads.push(String(input))
    return new Response(png)
  }
  const response = await figmaImages({ fileKey: 'fixture', hashes: Object.keys(urls) }, fetcher as typeof fetch)
  const data = await response.formData()
  expect(downloads.sort()).toEqual([urls[valid], urls[stale]])
  expect([...data.keys()]).toEqual([valid])
  expect((await figmaImages({ fileKey: '../path', hashes: [valid] }, fetcher as typeof fetch)).status).toBe(400)
})

test('SVG, Mermaid, text and bitmap payloads use their own canvas operations', async () => {
  const calls: unknown[] = []
  const record = (kind: string) => async (...args: unknown[]) => { calls.push([kind, ...args]); return true }
  const editor = {
    state: { currentPageId: 'page', selectedIds: new Set() },
    pasteSVG: record('svg'), pasteMermaid: record('diagram'), placeFiles: record('image'), pasteText: record('text'),
  } as unknown as Editor
  const point = { x: 42, y: 60 }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="30"/></svg>'
  const diagram = 'flowchart TD\nA --> B\nA --> C'
  const bitmap = new File(['preview'], 'screenshot.png', { type: 'image/png' })
  for (const text of [svg, diagram, 'Hello']) await insert(editor, eventFor('', text), 'paste', point)
  await insert(editor, eventFor('', '', [bitmap]), 'paste', point)
  expect(calls).toEqual([
    ['svg', svg, 42, 60], ['diagram', diagram, 42, 60],
    ['text', 'Hello', 42, 60, []], ['image', [bitmap], 42, 60],
  ])
})
