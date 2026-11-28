import {
  bindCollabGraphEvents, bindDocumentSync, bindVariableSync, createYjsGraphSync, readRoot,
  registerYjsObservers, roomDocumentData, type CollabEditor, type YNodes, type YRecords,
} from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'
import type { Doc } from 'yjs'

export function bindScene(editor: Editor, doc: Doc) {
  const adapter: CollabEditor = {
    get graph() { return editor.graph },
    isReadOnly: () => editor.state.hostRestrictions.readOnly,
    onEditorEvent: editor.onEditorEvent,
    requestRender: editor.requestRender,
    refreshVariables: editor.refreshVariables,
    refreshDocumentSettings: editor.refreshDocumentSettings,
  }
  const nodes: YNodes = doc.getMap('nodes')
  const images = doc.getMap<Uint8Array>('images')
  const meta = doc.getMap('meta')
  const vars: YRecords = doc.getMap('variables')
  const collections: YRecords = doc.getMap('collections')
  let remote = false
  let local = false
  let adopted = false
  const initialRoot = editor.graph.rootId
  const settings = bindDocumentSync({ editor: adapter, ydoc: doc, data: roomDocumentData(doc), meta, comments: false })
  const sync = createYjsGraphSync({
    getEditor: () => adapter,
    getYdoc: () => doc,
    getYnodes: () => nodes,
    getYimages: () => images,
    setSuppressYjsEvents: value => { local = value },
  })
  const stopObservers = registerYjsObservers({
    editor: adapter, ynodes: nodes, yimages: images,
    getSuppressYjsEvents: () => local,
    setSuppressGraphSync: value => { remote = value },
    applyYjsToGraph(events) {
      sync.applyYjsToGraph(events)
      if (!adopted && editor.graph.rootId === readRoot(meta)) {
        adopted = true
        if (initialRoot !== editor.graph.rootId && editor.graph.getNode(initialRoot))
          editor.graph.deleteNode(initialRoot)
        sync.dropLayersOutsideRoom()
      }
      settings.follow()
    },
  })
  const variables = bindVariableSync({ editor: adapter, ydoc: doc, yvariables: vars, ycollections: collections })
  const stopGraph = bindCollabGraphEvents({
    editor: adapter, getYdoc: () => doc, getYnodes: () => nodes,
    getSuppressGraphSync: () => remote, syncLocalEdit: sync.syncLocalEdit,
  })

  return {
    share() {
      settings.share()
      sync.syncAllNodesToYjs()
      variables.share()
      adopted = true
    },
    dispose() {
      stopGraph()
      stopObservers()
      variables.dispose()
      settings.dispose()
    },
  }
}
