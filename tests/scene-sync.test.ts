import { expect, test } from 'bun:test'
import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import * as Y from 'yjs'
import { bindScene } from '../src/shared/scene-sync'

function replica(state?: Uint8Array) {
  const doc = new Y.Doc()
  const editor = createEditor({ graph: new SceneGraph() })
  const binding = bindScene(editor, doc)
  if (state) Y.applyUpdate(doc, state)
  return {
    doc, editor, binding,
    close() { binding.dispose(); editor.dispose(); doc.destroy() },
  }
}

test('peers merge simultaneous edits to different properties of a shared layer', async () => {
  const origin = replica()
  const page = origin.editor.graph.getPages()[0]
  const layer = origin.editor.graph.createNode('RECTANGLE', page.id, { width: 40, height: 40 })
  origin.binding.share()
  const state = Y.encodeStateAsUpdate(origin.doc)
  const vector = Y.encodeStateVector(origin.doc)
  const first = replica(state)
  const second = replica(state)
  try {
    expect(first.editor.graph.getPages().map(page => page.id)).toEqual([page.id])
    const nodeIds = (graph: SceneGraph) => new Set([...graph.getAllNodes()].map(node => node.id))
    expect(nodeIds(first.editor.graph)).toEqual(nodeIds(origin.editor.graph))
    first.editor.graph.updateNode(layer.id, { width: 80 })
    second.editor.graph.updateNode(layer.id, { height: 60 })
    await Promise.resolve()
    const firstUpdate = Y.encodeStateAsUpdate(first.doc, vector)
    const secondUpdate = Y.encodeStateAsUpdate(second.doc, vector)
    Y.applyUpdate(first.doc, secondUpdate)
    Y.applyUpdate(second.doc, firstUpdate)
    for (const peer of [first, second]) {
      expect(peer.editor.graph.getNode(layer.id)).toMatchObject({ width: 80, height: 60 })
    }
  } finally {
    origin.close()
    first.close()
    second.close()
  }
})

// Either peer can win Yjs's concurrent write of the collection order.
test.each([1, 2])('concurrent deletion and addition preserve token order and bindings (deleting client %i)', async clientId => {
  const origin = replica()
  origin.doc.clientID = 3
  const { graph } = origin.editor
  const collection = graph.createCollection('Theme')
  const red = { r: 1, g: 0, b: 0, a: 1 }
  const brand = graph.createVariable('Brand', 'COLOR', collection.id, red)
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [{ type: 'SOLID', color: red, opacity: 1, visible: true }],
    boundVariables: { 'fills/0/color': brand.id },
  })
  origin.binding.share()
  const state = Y.encodeStateAsUpdate(origin.doc)
  const first = replica(state)
  const second = replica(state)

  first.doc.clientID = clientId
  second.doc.clientID = 3 - clientId

  async function exchange() {
    await Promise.resolve()
    const toSecond = Y.encodeStateAsUpdate(first.doc, Y.encodeStateVector(second.doc))
    const toFirst = Y.encodeStateAsUpdate(second.doc, Y.encodeStateVector(first.doc))
    Y.applyUpdate(second.doc, toSecond)
    Y.applyUpdate(first.doc, toFirst)
  }

  try {
    first.editor.removeVariable(brand.id)
    const other = { ...structuredClone(brand), id: 'muted', name: 'Muted' }
    second.editor.addVariable(other)
    await exchange()
    for (const { editor } of [first, second]) {
      expect(editor.graph.variables.get(brand.id)?.deleted).toBe(true)
      expect(editor.graph.variableCollections.get(collection.id)?.variableIds).toEqual([other.id])
      expect(editor.getVariablesForCollection(collection.id).map(v => v.name)).toEqual(['Muted'])
    }

    first.editor.undoAction()
    await exchange()
    for (const { editor } of [first, second]) {
      expect(editor.getVariablesForCollection(collection.id).map(v => v.name)).toEqual(['Brand', 'Muted'])
      expect(editor.graph.getNode(layer.id)?.boundVariables['fills/0/color']).toBe(brand.id)
    }

    const late = replica(Y.encodeStateAsUpdate(first.doc))
    try {
      expect(late.editor.graph.variableCollections.get(collection.id)?.variableIds).toEqual([brand.id, other.id])
      expect(late.editor.graph.getNode(layer.id)?.boundVariables['fills/0/color']).toBe(brand.id)
    } finally {
      late.close()
    }

    first.editor.redoAction()
    await exchange()
    for (const { editor } of [first, second]) {
      expect(editor.graph.variableCollections.get(collection.id)?.variableIds).toEqual([other.id])
    }
  } finally {
    first.close()
    second.close()
    origin.close()
  }
})

test('color conversion, undo and FIG compression follow the document across peers', async () => {
  const source = replica()
  const { editor } = source
  const graph = editor.graph
  const color = { r: 0.2, g: 0.4, b: 0.6, a: 1 }
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [{ type: 'SOLID', color, opacity: 1, visible: true }],
  })
  source.binding.share()
  const peer = replica(Y.encodeStateAsUpdate(source.doc))
  const sync = async () => {
    await Promise.resolve()
    Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(source.doc, Y.encodeStateVector(peer.doc)))
  }
  try {
    editor.setFigCompression('smallest')
    await editor.setDocumentColorSpace('display-p3', 'convert')
    await sync()
    const remote = peer.editor.graph
    expect(peer.editor.figCompression()).toBe('smallest')
    expect(remote.documentColorSpace).toBe('display-p3')
    expect(remote.getNode(layer.id)?.fills[0].color.b).not.toBeCloseTo(0.6, 4)
    editor.undoAction()
    await sync()
    expect(remote.documentColorSpace).toBe('srgb')
    expect(remote.getNode(layer.id)?.fills[0].color.b).toBeCloseTo(0.6, 4)
    expect(peer.editor.figCompression()).toBe('smallest')
  } finally {
    peer.close()
    source.close()
  }
})
