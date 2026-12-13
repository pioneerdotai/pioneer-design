<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowReactive, ref, watch } from 'vue'
import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { createShaderRasterizer } from '@open-pencil/vue/canvas/surface'
import { designIcons } from '@/shared/design-icons'
import { loadFont } from '@/client/editor-fonts'
import { provideEditor } from '@open-pencil/vue'
import { SceneGraph } from '@open-pencil/scene-graph'
import { tryParseColor } from '@open-pencil/scene-graph/color'
import type { DocumentInfo } from '../../shared/documents'
import { makeFig } from '../../client/fig'
import { download, exportName } from '@/client/export/design-export'
import { fetchFigmaImages } from '../../client/figma-images'
import { joinDesign } from '../../client/collaboration'
import { usePioneerTheme } from '../../client/pioneer-theme'
import { workspaceTools } from '@/components/icons'
import { providePresence } from './context/presence'
import { provideDocumentEditor } from './context/document-editor'
import EditorWorkspace from './EditorWorkspace.vue'

const { doc: opening } = defineProps<{ doc: DocumentInfo }>()
const graph = new SceneGraph()
const emit = defineEmits<{ back: []; open: [document: DocumentInfo] }>()
const firstPage = graph.getPages()[0]
if (!firstPage) throw new Error('This design has no pages.')
const state = shallowReactive(createDefaultEditorState(firstPage.id))
state.documentName = opening.title
const clipboardImages = new AbortController()
async function resolveFigmaClipboardImages(key: string, hashes: string[]): Promise<ReadonlyMap<string, Uint8Array>> {
  const images = await fetchFigmaImages(key, hashes, clipboardImages.signal)
  if (clipboardImages.signal.aborted) return new Map()
  collaboration.shareImages(images)
  return images
}
const editor = createEditor({
  graph, state, icons: designIcons, loadFont, shaderRasterizer: createShaderRasterizer(), resolveFigmaClipboardImages,
})
// The menu asks these two capabilities even when editing is unavailable.
const { canArrangeNodes, canAutoArrangeNodes } = editor
editor.canArrangeNodes = ids => !state.hostRestrictions.readOnly && canArrangeNodes(ids)
editor.canAutoArrangeNodes = ids => !state.hostRestrictions.readOnly && canAutoArrangeNodes(ids)
editor.setHostRestrictions({ tools: workspaceTools })
provideEditor(editor)
const workspace = provideDocumentEditor(editor, opening.id)
const appearance = usePioneerTheme()
onMounted(() => {
  watch(appearance, ({ mode }) => {
    const styles = getComputedStyle(document.documentElement)
    const color = (token: string) => tryParseColor(styles.getPropertyValue(token).trim())
    const background = color('--color-ruler-bg')
    const tick = color('--color-ruler-tick')
    const text = color('--color-ruler-text')
    const accent = color('--color-accent')
    const foreground = color('--color-on-accent')
    state.theme = mode
    state.rulerTheme = background && tick && text ? { background, tick, text } : undefined
    state.selectionTheme = accent && foreground ? { color: accent, foreground } : undefined
    editor.requestRepaint()
  }, { immediate: true, flush: 'post' })
})
const collaboration = joinDesign(editor, opening)
const { doc, participants, connected, pending, ready } = collaboration
providePresence(workspace, participants, collaboration.publishView)
const canvasError = ref('')
const error = computed(() => canvasError.value || collaboration.error.value)
const leaving = ref(false)
const saveStatus = computed(() => {
  if (!ready.value) return 'Connecting…'
  if (!connected.value) return 'Reconnecting…'
  if (pending.value) return 'Saving…'
  return 'Saved'
})

function participantColor(id: string) {
  const colors = [
    { r: .27, g: .60, b: .94, a: 1 }, { r: .71, g: .43, b: .95, a: 1 },
    { r: .21, g: .68, b: .49, a: 1 }, { r: .90, g: .49, b: .28, a: 1 },
  ]
  const index = [...id].reduce((value, letter) => (value * 31 + letter.charCodeAt(0)) % colors.length, 0)
  return colors[index]
}

// Cursors are a canvas overlay. A scene change here would reset active Preview controls.
watch([participants, () => state.currentPageId, () => workspace.state.showRemoteCursors], ([people, page, visible]) => {
  state.presenceCursors = !visible ? [] : people.flatMap(person =>
    !person.self && person.pointer?.pageId === page ? [{
      ...person.pointer, id: person.id, kind: person.kind, name: person.name, color: participantColor(person.userId),
    }] : [])
  editor.requestRepaint()
}, { immediate: true })

async function save() {
  await workspace.codeDraft.flush?.()
  await collaboration.connect()
  return collaboration.flush()
}
async function leave(action: () => void) {
  if (leaving.value) return
  leaving.value = true
  if (state.editingTextId) editor.commitTextEdit()
  const saved = await save()
  leaving.value = false
  if (saved) action()
}
async function downloadDesign() {
  await workspace.codeDraft.flush?.()
  if (state.editingTextId) editor.commitTextEdit()
  const name = exportName(doc.value.title)
  download(await makeFig(editor.graph, doc.value.title), name + '.fig', 'application/octet-stream')
}

function shortcut(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
  event.preventDefault()
  if (state.editingTextId) editor.commitTextEdit()
  void save()
}
function unload(event: BeforeUnloadEvent) {
  if (pending.value) event.preventDefault()
}
window.addEventListener('keydown', shortcut)
window.addEventListener('beforeunload', unload)
onBeforeUnmount(() => {
  clipboardImages.abort()
  collaboration.dispose()
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('beforeunload', unload)
  editor.dispose()
})
</script>

<template>
  <EditorWorkspace :doc :save-status :leaving :participants :hydrated="ready" :download="downloadDesign" :error @save="save" @back="leave(() => emit('back'))"
    @open="next => leave(() => emit('open', next))" @close="leave"
    @pointer="collaboration.publishPointer"
    @pointer-leave="collaboration.clearPointer"
    @failed="canvasError = 'Canvas could not start.'"
 />
</template>
