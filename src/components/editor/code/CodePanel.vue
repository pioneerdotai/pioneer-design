<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useEditor } from '@open-pencil/vue'
import { useMessages } from '@open-pencil/vue/i18n'
import type { ComponentStyling } from '@open-pencil/dom-css/export'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import CodeViewer from '@/components/code-editor/CodeViewer.vue'
import { generatedCodeAsync, generatedDesignJSX } from './generated'
import type { CodeSource } from './templates'

const SpecMarkdown = defineAsyncComponent(() => import('./SpecMarkdown.vue'))
const editor = useEditor()
const spec = computed(() => {
  void editor.state.sceneVersion
  const node = editor.getSelectedNode()
  return node?.type === 'SPEC' ? node.id : null
})
const code = useMessages('code')
const source = ref<CodeSource>('design-jsx')
const styling = ref<ComponentStyling>('css')
const output = ref('')
const error = ref('')
const loading = ref(false)
const ids = computed(() => [...editor.state.selectedIds])
const sourceOptions = [
  { value: 'design-jsx', label: 'Design JSX' },
  { value: 'html-css', label: 'HTML' },
  { value: 'vue', label: 'Vue' },
  { value: 'react', label: 'React' },
] satisfies { value: CodeSource; label: string }[]
const stylingOptions = [{ value: 'css', label: 'CSS' }, { value: 'tailwind', label: 'Tailwind' }]

function setSource(value: string) {
  const item = sourceOptions.find((option) => option.value === value)
  if (item) source.value = item.value
}

function setStyling(value: string) {
  if (value === 'css' || value === 'tailwind') styling.value = value
}

watch([source, styling, ids, () => editor.state.sceneVersion], async ([selected, style, nodes], _, cleanup) => {
  let cancelled = false
  cleanup(() => { cancelled = true })
  error.value = ''
  loading.value = false
  if (spec.value || !nodes.length) {
    output.value = ''
    return
  }
  try {
    loading.value = true
    const result = selected === 'design-jsx'
      ? generatedDesignJSX(editor.graph, nodes)
      : await generatedCodeAsync(selected, style, editor.graph, nodes)
    if (!cancelled) output.value = result.code
  } catch (cause) {
    if (!cancelled) {
      output.value = ''
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (!cancelled) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <SpecMarkdown v-if="spec" :key="spec" />
  <div v-else class="flex h-full min-h-0 flex-col" data-test-id="code-panel">
    <header class="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
      <AppSelect :model-value="source" :options="sourceOptions" :label="code.source"
        data-test-id="code-panel-source" :ui="{ trigger: 'h-7 min-w-0 flex-1 text-2xs' }"
        @update:model-value="setSource" />
      <SegmentedControl v-if="source !== 'design-jsx'" :model-value="styling" :options="stylingOptions"
        :label="code.styling" :ui="{ root: 'shrink-0' }" @update:model-value="setStyling" />
    </header>
    <p v-if="error" role="alert" class="px-3 py-2 text-error">{{ error }}</p>
    <p v-else-if="!ids.length" class="px-3 py-2 text-muted">{{ code.noSelection }}</p>
    <p v-else-if="loading && !output" role="status" class="px-3 py-2 text-muted">Generating code…</p>
    <CodeViewer v-else :code="output" language="design-jsx" :label="code.source" fill
      class="min-h-0 flex-1 rounded-none border-0" />
  </div>
</template>
