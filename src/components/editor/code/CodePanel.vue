<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  useTemplateRef,
  watch
} from 'vue'
import { resolveEditorProfile } from '@open-pencil/core'
import { JSX_REFERENCE } from '@open-pencil/design-jsx'
import type { SceneNode } from '@open-pencil/scene-graph'
import { useEditorEvent } from '@open-pencil/vue/editor/events'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'
import { selectionLink } from '@/client/selection-link'
import { useEditorStore } from '../context/document-editor'
import { generatedCodeAsync, generatedDesignJSX } from './generated'
import { useCodeLayers } from './layers/use'
import {
  codeSelection,
  createCodeEditSession,
  previewCode,
  reapplyCanvasEdits,
  resetCodePreview,
  type CodeEditSession
} from './live-preview'
import { codeStyling, isStyling } from './styling'
import { starterSourceFor, type CodeSource } from './templates'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

const CodeEditor = defineAsyncComponent(() => import('@/components/code-editor/CodeEditor.vue'))
const SpecMarkdown = defineAsyncComponent(() => import('./SpecMarkdown.vue'))
const store = useEditorStore()
const spec = computed(() => {
  void store.state.sceneVersion
  const node = store.getSelectedNode()
  return node?.type === 'SPEC' ? node.id : null
})
const code = useMessages('code')
const { locale } = useLocale()
const common = useMessages('common')
const source = ref<CodeSource>('design-jsx')
const codeEditor = useTemplateRef<InstanceType<typeof CodeEditor>>('codeEditor')
const codeLayers = useCodeLayers(source)
const draft = ref('')
const edited = ref(false)
const composing = ref(false)
const status = ref<'idle' | 'updating' | 'updated' | 'error'>('idle')
const error = ref('')
const session = shallowRef<CodeEditSession | null>(null)
const selectionKey = computed(() => JSON.stringify([store.state.currentPageId, ...store.state.selectedIds]))
const link = computed(() =>
  store.state.selectedIds.size
    ? selectionLink(store.documentId, store.state.currentPageId, store.state.selectedIds)
    : ''
)
const showEmptyState = computed(
  () => source.value !== 'html-css' && !store.state.selectedIds.size && !composing.value && !edited.value
)
const sourceOptions = computed(() => [
  { value: 'design-jsx' as const, label: code.value.sourceDesignJSX },
  { value: 'html-css' as const, label: code.value.sourceHTML },
  { value: 'vue' as const, label: code.value.sourceVue },
  { value: 'react' as const, label: code.value.sourceReact }
])
/** Components are generated; Design JSX and HTML are edited into layers. */
const readOnly = computed(() => source.value === 'vue' || source.value === 'react')
/** Tailwind Variants chooses utilities by props, which components have and HTML does not. */
const stylingOptions = computed(() => [
  { value: 'css', label: code.value.stylingCSS },
  { value: 'tailwind', label: code.value.stylingTailwind },
  ...(readOnly.value ? [{ value: 'tailwind-variants', label: 'Tailwind Variants' }] : [])
])
/** The styling the control shows: HTML styled with Tailwind Variants takes plain Tailwind. */
const shownStyling = computed(() =>
  !readOnly.value && codeStyling.value === 'tailwind-variants' ? 'tailwind' : codeStyling.value
)
/** A read-only document's code is read, never previewed or applied back. */
const codeReadOnly = computed(() => {
  const profile = resolveEditorProfile(store.state)
  return (
    readOnly.value || store.state.hostRestrictions.readOnly || !profile.edits || profile.layerEdits !== 'all'
  )
})
const editorLabel = computed(() => {
  if (source.value === 'html-css') return code.value.editorHTMLCSSLabel
  if (source.value === 'vue') return code.value.sourceVue
  if (source.value === 'react') return code.value.sourceReact
  return code.value.editorDesignLabel
})
/** What the empty state says each generated source shows for a selection. */
const emptyDescription = computed(() => {
  if (source.value === 'design-jsx') return codeReadOnly.value ? '' : code.value.noSelectionDesignJSX
  return code.value.noSelectionComponents({ framework: editorLabel.value })
})
const statusTone = computed(() => {
  if (status.value === 'error') return 'error'
  if (status.value === 'updated') return 'success'
  return 'neutral'
})
const statusText = computed(() => {
  if (status.value === 'updating' || generating.value) return code.value.updating
  if (status.value === 'error') return code.value.previewFailed
  if (edited.value) return code.value.updatedLive
  return code.value.jsxUpToDate
})

// Invalidate stale generation and debounce work when the selection changes.
// Keep CodeMirror's own typing history local to a single draft.
const generating = ref(false)
const editorKey = ref(0)
let generation = 0
let version = 0
let timer: ReturnType<typeof setTimeout> | undefined
let queue = Promise.resolve()
let following = ''
let applying = false
let disposed = false
let canvasEdits = new Map<string, Partial<SceneNode>>()

function fail(message: string) {
  status.value = 'error'
  error.value = message
}

const copyError = ref(false)
function copyFailed() {
  copyError.value = true
}

async function generate() {
  const ticket = ++generation
  const ids = codeSelection(store).map((layer) => layer.id)
  const format = source.value
  generating.value = false
  if (spec.value) return
  if (!ids.length) {
    codeLayers.showGenerated(null)
    draft.value = starterSourceFor(format, shownStyling.value)
    return
  }
  try {
    generating.value = format !== 'design-jsx'
    const result =
      format === 'design-jsx'
        ? generatedDesignJSX(store.graph, ids)
        : await generatedCodeAsync(format, shownStyling.value, store.graph, ids)
    if (ticket !== generation) return
    draft.value = result.code
    codeLayers.showGenerated(result)
  } catch (cause) {
    if (ticket === generation) {
      draft.value = ''
      codeLayers.showGenerated(null)
      fail(cause instanceof Error ? cause.message : String(cause))
    }
  } finally {
    if (ticket === generation) generating.value = false
  }
}

function startDraft() {
  version++
  clearTimeout(timer)
  timer = undefined
  canvasEdits.clear()
  following = selectionKey.value
  session.value = null
  edited.value = false
  composing.value = false
  codeLayers.showGenerated(null)
  store.setCodeFocusNode(null)
  error.value = ''
  draft.value = ''
  status.value = 'idle'
  copyError.value = false
  editorKey.value++
  void generate()
}

useEditorEvent('node:updated', (id, changes) => {
  if (edited.value && !applying && source.value === 'design-jsx' && status.value !== 'updated')
    canvasEdits.set(id, { ...canvasEdits.get(id), ...structuredClone(changes) })
})

async function apply(ticket: number) {
  const current = () => ticket === version && !codeReadOnly.value
  if (!current()) return
  if (!draft.value.trim()) return fail('Enter code to preview layers.')
  if (!session.value) {
    const result = createCodeEditSession(store)
    if (!result.ok) return fail(result.error)
    session.value = result.session
  }
  const active = session.value
  applying = true
  try {
    const html = source.value === 'html-css'
    const result = await previewCode(store, active, draft.value, html ? shownStyling.value : null, current)
    if (!current()) return
    if (!result.ok) return fail(result.error)
    if (html) codeLayers.showGenerated(null)
    else codeLayers.showPreview(result.layers)
    following = selectionKey.value
    status.value = 'updated'
    if (canvasEdits.size) {
      await nextTick()
      if (current()) {
        reapplyCanvasEdits(store, active, canvasEdits)
        canvasEdits.clear()
        codeEditor.value?.patchFromLayers()
      }
    }
  } catch (cause) {
    if (current()) fail(cause instanceof Error ? cause.message : String(cause))
  } finally {
    applying = false
    if (!disposed && following !== selectionKey.value) startDraft()
  }
}

function flush() {
  if (timer) {
    clearTimeout(timer)
    timer = undefined
    const ticket = version
    queue = queue.then(() => apply(ticket))
  }
  return queue
}

store.codeDraft.flush = flush

function updateDraft(value: string, origin: 'user' | 'layers') {
  draft.value = value
  if (origin === 'layers' || codeReadOnly.value) return
  version++
  generation++
  edited.value = true
  error.value = ''
  status.value = 'updating'
  clearTimeout(timer)
  timer = setTimeout(flush, 350)
}

async function resetDraft() {
  version++
  clearTimeout(timer)
  await queue
  if (session.value && !codeReadOnly.value) resetCodePreview(store, session.value)
  startDraft()
}

async function changeSource(next: string) {
  const choice = sourceOptions.value.find((item) => item.value === next)
  if (!choice || source.value === choice.value) return
  await flush()
  source.value = choice.value
  startDraft()
}

async function changeStyling(next: string) {
  if (!isStyling(next) || shownStyling.value === next) return
  await flush()
  codeStyling.value = next
  startDraft()
}

function followCanvas() {
  if (applying || disposed) return
  if (following !== selectionKey.value) startDraft()
  else if (!edited.value) void generate()
  else if (source.value === 'design-jsx') codeEditor.value?.patchFromLayers()
}

watch([selectionKey, () => store.state.sceneVersion], followCanvas, { immediate: true })
watch(
  spec,
  (value) => {
    store.designCheck.codeVisible.value = !value
  },
  { immediate: true }
)
let frame = 0
useEditorEvent('node:previewUpdated', () => {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    followCanvas()
  })
})
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(frame)
  store.designCheck.codeVisible.value = false
  store.setCodeFocusNode(null)
  void flush().finally(() => {
    if (store.codeDraft.flush === flush) store.codeDraft.flush = undefined
  })
})
</script>

<template>
  <SpecMarkdown v-if="spec" :key="spec" />
  <div v-else data-test-id="code-panel" class="flex h-full min-h-0 flex-col">
    <header class="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
      <AppSelect
        :model-value="source"
        :options="sourceOptions"
        :label="code.source"
        data-test-id="code-panel-source"
        :ui="{ trigger: 'h-7 min-w-0 flex-1 text-2xs' }"
        @update:model-value="changeSource"
      />
      <AppCopyButton
        v-if="source === 'design-jsx'"
        icon
        :value="JSX_REFERENCE"
        :label="code.copyJSXReference"
        :copied-label="common.copied"
        data-test-id="code-panel-copy-ref"
        @failed="copyFailed"
        @copied="copyError = false"
      >
        <template #icon><icon-lucide-book-open class="size-3" aria-hidden="true" /></template>
      </AppCopyButton>
      <AppCopyButton
        v-if="link"
        icon
        :value="link"
        :label="locale === 'ru' ? 'Скопировать ссылку на выделение' : 'Copy link to selection'"
        :copied-label="common.copied"
        data-test-id="code-panel-copy-link"
        @failed="copyFailed"
        @copied="copyError = false"
      >
        <template #icon><icon-lucide-link class="size-3" aria-hidden="true" /></template>
      </AppCopyButton>
      <SegmentedControl
        v-if="source !== 'design-jsx'"
        :model-value="shownStyling"
        :options="stylingOptions"
        :label="code.styling"
        data-test-id="code-panel-styling"
        :ui="{ root: 'w-full flex-wrap' }"
        @update:model-value="changeStyling"
      />
    </header>

    <AppPlaceholder
      v-if="showEmptyState"
      :label="code.noSelection"
      :description="emptyDescription"
      :fill="false"
      :ui="{ root: 'pt-10' }"
      data-test-id="code-panel-empty"
    >
      <template #icon>
        <icon-lucide-code class="size-4" />
      </template>
      <template v-if="source === 'design-jsx' && !codeReadOnly" #action>
        <AppButton color="neutral" variant="soft" size="xs" @click="composing = true">
          <icon-lucide-pencil class="size-3" />
          {{ code.writeJSX }}
        </AppButton>
      </template>
    </AppPlaceholder>

    <div v-else class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CodeEditor
        :key="editorKey"
        ref="codeEditor"
        :autofocus="composing"
        :model-value="draft"
        :language="source"
        :read-only="codeReadOnly || generating"
        :label="editorLabel"
        :layer-links="codeLayers.links.value"
        :layer-issues="codeLayers.issues.value"
        @update:model-value="updateDraft"
        :describe-layer="source === 'design-jsx' ? codeLayers.describe : undefined"
        :layer-snippet="source === 'design-jsx' ? codeLayers.snippet : undefined"
        @active-layers="codeLayers.markActive"
      />
    </div>

    <div
      v-if="error || copyError"
      role="alert"
      data-test-id="code-panel-error"
      class="max-h-32 shrink-0 overflow-auto break-words border-t border-error-border bg-error-bg px-3 py-2 text-2xs leading-snug text-error"
    >
      {{ error || 'Could not copy to the clipboard.' }}
    </div>

    <footer
      v-if="!showEmptyState"
      class="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2"
    >
      <span
        data-test-id="code-panel-status"
        class="min-w-0 truncate text-3xs"
        :data-tone="statusTone"
        :class="{
          'text-error': error,
          'text-success': statusTone === 'success',
          'text-muted': statusTone === 'neutral'
        }"
      >
        {{ readOnly ? code.generatedReadOnly : statusText }}
      </span>
      <div class="flex items-center gap-1">
        <AppButton
          v-if="edited && !codeReadOnly"
          color="neutral"
          variant="ghost"
          size="xs"
          data-test-id="code-panel-reset"
          @click="resetDraft"
        >
          <icon-lucide-rotate-ccw class="size-3" />
          {{ code.reset }}
        </AppButton>
        <AppCopyButton
          v-if="draft && !generating"
          :value="draft"
          :label="common.copy"
          :copied-label="common.copied"
          size="xs"
          data-test-id="code-panel-copy"
          @failed="copyFailed"
          @copied="copyError = false"
        />
      </div>
    </footer>
  </div>
</template>
