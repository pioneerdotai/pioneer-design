import { inject, onScopeDispose, provide, type InjectionKey } from 'vue'
import type { Editor } from '@open-pencil/core'
import { createDesignCheck, type DesignCheck } from '@/components/design-check/model/session'

const documentEditor: InjectionKey<Editor & { designCheck: DesignCheck }> = Symbol('design-document-editor')

export function provideDocumentEditor(editor: Editor) {
  const designCheck = createDesignCheck(editor, editor.state)
  provide(documentEditor, Object.assign(editor, { designCheck }))
  onScopeDispose(designCheck.dispose)
}

export function useEditorStore() {
  const editor = inject(documentEditor)
  if (!editor) throw new Error('Document editor context is missing.')
  return editor
}
