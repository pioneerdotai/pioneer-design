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
    expect(first.editor.graph.getAllNodes().length).toBe(origin.editor.graph.getAllNodes().length)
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
