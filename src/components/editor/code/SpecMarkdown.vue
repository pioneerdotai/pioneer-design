<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { autocompletion, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { useCodeMirror } from '@/components/code-editor/useCodeMirror'
import { specMarkdown, specMarkdownCompletion } from '@/components/code-editor/markdown'
import { codeEditorTheme, codeViewerFillTheme } from '@/theme/code/editor'
import { useEditorStore } from '../context/document-editor'
import { useSpecSource } from './spec-source'

const editor = useEditorStore()
const source = useSpecSource(editor)
source.begin()
const error = ref('')
const loaded = ref(false)
const host = useTemplateRef('host')
let incoming = false
let dirty = false
let applying = false
let draft = ''
let version = 0
let timer: ReturnType<typeof setTimeout> | undefined

// Keep successive edits in order. The session stays bound to this spec when selection moves.
async function flush() {
  clearTimeout(timer)
  if (applying || !dirty || editor.state.hostRestrictions.readOnly) return
  applying = true
  try {
    while (dirty) {
      dirty = false
      const result = await source.apply(draft)
      if (dirty) continue
      error.value = result.ok ? '' : result.error
      if (result.ok && result.markdown !== draft) display(result.markdown)
    }
  } finally { applying = false }
}
const view = useCodeMirror(host, {
  doc: () => '',
  label: () => 'Spec Markdown',
  theme: dark => [codeViewerFillTheme, codeEditorTheme(dark)],
  reactive: [() => EditorState.readOnly.of(!loaded.value || editor.state.hostRestrictions.readOnly)],
  extensions: [
    specMarkdown(), history(), EditorView.lineWrapping,
    autocompletion({ override: [specMarkdownCompletion(source.names)], defaultKeymap: false }),
    keymap.of([...completionKeymap, ...historyKeymap, ...defaultKeymap]),
    EditorView.updateListener.of(update => {
      if (!update.docChanged || incoming) return
      version++
      draft = update.state.doc.toString()
      dirty = true
      clearTimeout(timer)
      timer = setTimeout(flush, 120)
    }),
    EditorView.domEventHandlers({ blur: () => { void flush() } }),
  ],
})
function display(markdown: string) {
  const cm = view.value
  if (!cm || cm.state.doc.toString() === markdown) return
  incoming = true
  try {
    cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: markdown }, annotations: Transaction.addToHistory.of(false) })
  } finally { incoming = false }
}
watch([view, () => editor.state.sceneVersion], async ([cm], _, cleanup) => {
  if (!cm || applying || dirty || error.value) return
  const started = version
  let stale = false
  cleanup(() => { stale = true })
  try {
    const read = await source.read()
    if (!read || stale || started !== version) return
    display(read.markdown)
    loaded.value = true
  } catch (cause) { if (!stale) error.value = String(cause) }
})
onBeforeUnmount(() => { void flush() })
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-test-id="spec-markdown">
    <header class="border-b border-border px-3 py-2 text-xs">Markdown</header>
    <p v-if="error" role="alert" class="px-3 py-2 text-error">{{ error }}</p>
    <div ref="host" class="min-h-0 flex-1 overflow-hidden" />
  </div>
</template>
