import {
  bindCollabGraphEvents, bindDocumentSync, bindVariableSync, createYjsGraphSync, readRoot,
  registerYjsObservers, roomDocumentData, type CollabEditor, type YNodes, type YRecords,
} from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'
import type { VariableCollection } from '@open-pencil/scene-graph'
import type { Doc } from 'yjs'

function restoreOrder(editor: Editor, collection: VariableCollection, ids: string[]) {
  if (ids.length === collection.variableIds.length && ids.every((id, i) => id === collection.variableIds[i])) return
  editor.graph.runOutsideEdits(() => {
    editor.graph.willChangeCollection(collection.id)
    collection.variableIds = ids
  })
}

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

  // History restores the collection order from before peers changed its membership.
  // Match collab's receive order before bindVariableSync publishes the replay.
  const stopReplay = editor.onEditorEvent('history:changed', (action, step) => {
    if (action !== 'undo' && action !== 'redo') return
    const { graph } = editor
    for (const item of step?.changes ?? []) {
      if (item.kind !== 'document') continue
      for (const { id } of item.change.collections) {
        const collection = graph.variableCollections.get(id)
        if (!collection || collection.deleted) continue
        const live = new Set<string>()
        for (const variable of graph.variables.values()) {
          if (variable.collectionId === id && !variable.deleted) live.add(variable.id)
        }
        const kept = collection.variableIds.filter(variableId => live.delete(variableId))
        restoreOrder(editor, collection, [...kept, ...Array.from(live).sort()])
      }
    }
  })
  const variables = bindVariableSync({ editor: adapter, ydoc: doc, yvariables: vars, ycollections: collections })

  // On remote undo the shared order can already contain the restored id. In that
  // case Yjs sends only the variable, and collab appends it to the local list.
  const onRestore: Parameters<YRecords['observeDeep']>[0] = (events, transaction) => {
    if (transaction.local) return
    for (const event of events) {
      if (event.changes.keys.get('deleted')?.oldValue !== true) continue
      const [id] = event.path
      if (typeof id !== 'string') continue
      const variable = editor.graph.variables.get(id)
      if (!variable || variable.deleted) continue
      const collection = editor.graph.variableCollections.get(variable.collectionId)
      const order = collections.get(variable.collectionId)?.get('variableIds')
      if (!collection || !Array.isArray(order) || !order.includes(id)) continue
      const listed = new Set(collection.variableIds)
      const restored = order.filter((token): token is string => typeof token === 'string' && listed.delete(token))
      restoreOrder(editor, collection, [...restored, ...listed])
    }
  }
  vars.observeDeep(onRestore)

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
      vars.unobserveDeep(onRestore)
      stopReplay()
      variables.dispose()
      settings.dispose()
    },
  }
}
