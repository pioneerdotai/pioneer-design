import { provide, ref, shallowRef, useTemplateRef, type InjectionKey } from 'vue'
import { useFileDialog } from '@vueuse/core'
import { errorMessage } from '@open-pencil/std/errors'
import { IMPORTABLE_RASTER_TYPES } from '@open-pencil/scene-graph/images'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { filterCanvasFiles } from '@open-pencil/vue/canvas/drop'
import type { EditorShortcut } from '@open-pencil/vue/editor/keyboard'
import type { DesignTokenBundle } from '@open-pencil/core/io/formats/design-tokens'
import { exportSelection, type selectionFormats } from '@/client/export/design-export'
import { isDesignTokenFileName, readDesignTokenImport } from '../variables/model/design-tokens'
import type DocumentImport from '../workspace/DocumentImport.vue'
import type { EditorStore } from './context/document-editor'
import { insertionPoint } from './clipboard/paste'
import { pasteLayers } from './clipboard/web'

type Drop = (files: File[], point: Vector) => void
export const fileDrop: InjectionKey<Drop> = Symbol('file-drop')
const html = /\.(html?|xhtml)$/i
const markdown = /\.(md|markdown)$/i

export function useEditorFiles(editor: EditorStore, enabled: () => boolean, fail: (message: string) => void) {
  const importer = useTemplateRef<InstanceType<typeof DocumentImport>>('importer')
  const bundle = shallowRef<DesignTokenBundle | null>(null)
  const tokensOpen = ref(false)
  const exporting = ref(false)
  const placeDialog = useFileDialog({
    accept: [...IMPORTABLE_RASTER_TYPES, '.svg', '.html', '.htm', '.xhtml', '.md', '.markdown'].join(','),
    multiple: true, reset: true,
  })
  function open() {
    if (enabled()) importer.value?.pick()
  }
  async function selection(format: keyof typeof selectionFormats) {
    if (!enabled() || exporting.value) return
    exporting.value = true
    try {
      await exportSelection(editor, format)
    } catch (cause) {
      fail(errorMessage(cause))
    } finally {
      exporting.value = false
    }
  }

  async function place(files: File[], point: Vector) {
    const page = editor.state.currentPageId
    const editable = () => enabled() && !editor.state.hostRestrictions.readOnly && editor.state.currentPageId === page
    if (!editable()) return
    if (filterCanvasFiles(files).length === files.length && files.length) {
      try {
        if (!await editor.placeFiles(files, point.x, point.y)) fail('Could not read these images.')
      } catch (cause) { fail(errorMessage(cause)) }
      return
    }
    let x = point.x
    const errors = []
    for (const file of files) {
      if (!editable()) return
      try {
        if (html.test(file.name)) {
          await pasteLayers(editor, await file.text(), { x, y: point.y }, editable)
        } else if (markdown.test(file.name)) {
          const source = await file.text()
          if (!editable()) return
          const spec = await editor.placeSpecMarkdown(page, { x, y: point.y }, source, file.name.replace(markdown, ''))
          x += spec.width + 40
          continue
        } else if (!await editor.placeFiles([file], x, point.y)) {
          throw new Error('Could not read this image.')
        }
        x += (editor.getSelectedNode()?.width ?? 0) + 40
      } catch (cause) {
        errors.push(file.name + ' — ' + errorMessage(cause))
      }
    }
    if (errors.length) fail(errors.join(' · '))
  }
  placeDialog.onChange(files => {
    if (files?.length) void place([...files], insertionPoint(editor))
  })

  provide(fileDrop, async (files, point) => {
    if (!enabled()) return
    const documents: File[] = []
    const tokens: File[] = []
    const assets: File[] = []
    for (const file of files) {
      if (isDesignTokenFileName(file.name) || /\.zip$/i.test(file.name)) tokens.push(file)
      else if (!/\.drawio\.(svg|png)$/i.test(file.name) && (html.test(file.name) || filterCanvasFiles([file]).length))
        assets.push(file)
      else documents.push(file)
    }
    if (tokens.length && documents.length) return fail('Drop token files separately from documents to preview them.')
    if (assets.length || tokens.length) {
      if (editor.state.hostRestrictions.readOnly) return fail('This design is read-only.')
      await place(assets, point)
      if (tokens.length) {
        try {
          bundle.value = await readDesignTokenImport(tokens)
          tokensOpen.value = true
        } catch (cause) { fail(errorMessage(cause)) }
      }
    }
    if (documents.length && enabled()) await importer.value?.openFiles(documents)
  })

  const shortcuts: EditorShortcut[] = [
    { id: 'open-files', keys: 'Mod+O', run: open },
    { id: 'export-selection', keys: 'Mod+Shift+E', run: () => selection('png') },
  ]
  return {
    open, openURL: () => importer.value?.promptURL(), place: () => placeDialog.open(),
    selection, exporting, shortcuts, bundle, tokensOpen,
  }
}
