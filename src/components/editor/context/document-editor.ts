import { inject, onScopeDispose, provide, ref, watch, type InjectionKey } from 'vue'
import { LayerThumbnails, type Editor } from '@open-pencil/core'
import { createDesignCheck } from '@/components/design-check/model/session'
import { editorPreferences, setEditorPreference } from '@/client/editor-preferences'
import { createCanvasPaneRegistry } from '../panes/registry'
import { createEditorPreparationController } from '../preparation/controller'
import type { EditorPreparation } from '../preparation/types'

export type EditorStore = ReturnType<typeof provideDocumentEditor>
const documentEditor: InjectionKey<EditorStore> = Symbol('design-document-editor')

export function provideDocumentEditor(editor: Editor, documentId: string) {
  const state = Object.assign(editor.state, {
    statusesOpen: false, showRemoteCursors: true, iconPickerOpen: false, paletteOpen: false,
    variablesOpen: false, renameSelectionOpen: false, toolbarSettingsOpen: false,
    showUI: true, showRulers: true, preparation: null as EditorPreparation | null,
    documentColorSpace: editor.graph.documentColorSpace,
    snappingPreferences: { ...editorPreferences.snapping },
  })
  watch(() => state.snappingPreferences, value => setEditorPreference('snapping', { ...value }))
  const syncProfile = () => { state.documentColorSpace = editor.graph.documentColorSpace }
  onScopeDispose(editor.onEditorEvent('document:color-space-changed', syncProfile))
  onScopeDispose(editor.onEditorEvent('graph:replaced', syncProfile))
  const panes = createCanvasPaneRegistry(state)
  watch(panes.activePaneId, (id) => {
    const pane = panes.getPane(id)
    if (pane && pane.viewportWidth && pane.viewportHeight)
      editor.setViewportSize(pane.viewportWidth, pane.viewportHeight)
  }, { flush: 'sync' })
  const layerThumbnails = new LayerThumbnails(editor)
  const preparationController = createEditorPreparationController(state, undefined, { editor })
  const designCheck = createDesignCheck(editor, state)
  const store = Object.assign(editor, panes, {
    codeDraft: { flush: undefined as (() => Promise<void>) | undefined },
    documentId, state, layerThumbnails, preparationController, designCheck, settingsOpen: ref(false),
  })
  provide(documentEditor, store)
  onScopeDispose(() => {
    designCheck.dispose()
    preparationController.dispose()
    layerThumbnails.dispose()
  })
  return store
}

export function useEditorStore() {
  const editor = inject(documentEditor)
  if (!editor) throw new Error('Document editor context is missing.')
  return editor
}
