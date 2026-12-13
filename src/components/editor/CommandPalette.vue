<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { AppDialogRoot, AppDialogHeader } from '../ui/dialog'
import { useMessages } from '@open-pencil/vue/i18n'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'
import { exportTargets } from '@/client/export/design-export'
import { useEditorStore } from './context/document-editor'

const { menus } = defineProps<{ menus: { label: string; items: MenuEntry[] }[] }>()
const emit = defineEmits<{ failed: [message: string] }>()
const store = useEditorStore()
const { state } = store
const labels = useMessages('menu')
const input = ref<HTMLInputElement>()
const search = ref('')
const index = ref(0)
const recent = ref<string[]>([])
watch(() => state.currentPageId, id => {
  recent.value = [id, ...recent.value.filter(item => item !== id)].slice(0, 9)
}, { immediate: true })
watch(() => state.paletteOpen, () => { search.value = ''; index.value = 0 })

type Option = { name: string; group: string; shortcut?: string; run: () => unknown }
const results = computed(() => {
  const query = search.value.trim().toLowerCase()
  const options: Option[] = []
  void state.sceneVersion
  const pages = store.graph.getPages().filter(page => page.id !== state.currentPageId)
  for (const id of recent.value) {
    const page = pages.find(item => item.id === id)
    if (page) options.push({ group: 'Recent pages', name: page.name, run: () => store.switchPage(id) })
  }
  if (query) for (const page of pages) {
    if (!recent.value.includes(page.id)) options.push({ group: 'Pages', name: page.name, run: () => store.switchPage(page.id) })
  }
  const ids = [...state.selectedIds]
  if (ids.length) for (const formatId of ['png', 'svg']) {
    options.push({ name: formatId === 'png' ? labels.value.exportSelectionAsPNG : labels.value.exportSelectionAsSVG, group: labels.value.file,
      run: () => exportTargets(store, ids.map(nodeId => ({ target: { scope: 'node', nodeId }, formatId, options: { scale: 1 } }))) })
  }
  function add(group: string, items: MenuEntry[]) {
    for (const item of items) {
      if (item.separator || item.disabled || item.label === 'Command palette…') continue
      if (item.sub) add(item.label, item.sub)
      else if (item.action || item.onCheckedChange) options.push({
        name: item.label, group, shortcut: item.shortcut,
        run: () => item.onCheckedChange ? item.onCheckedChange(!item.checked) : item.action?.(),
      })
    }
  }
  for (const menu of menus) add(menu.label, menu.items)
  return options.filter(item => query.split(/\s+/).every(word => (item.group + ' ' + item.name).toLowerCase().includes(word)))
})
watch(search, () => { index.value = 0 })
function move(delta: number) {
  const count = results.value.length
  if (!count) return
  index.value = (index.value + delta + count) % count
  void nextTick(() => document.getElementById('palette-' + index.value)?.scrollIntoView({ block: 'nearest' }))
}
async function choose(option?: Option) {
  if (!option) return
  state.paletteOpen = false
  await nextTick()
  try { await option.run() }
  catch (error) { emit('failed', String(error)) }
}
</script>
<template>
  <AppDialogRoot v-model:open="state.paletteOpen" size="md" :aria-describedby="undefined" data-test-id="command-palette" @open-auto-focus.prevent="input?.focus()">
    <AppDialogHeader heading="Command palette" />
    <input ref="input" class="mx-3 rounded border border-border px-3 py-2" autofocus type="search" aria-label="Search commands"
      aria-controls="palette-options" :aria-activedescendant="results.length ? 'palette-' + index : undefined"
      placeholder="Search commands and pages" v-model="search" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
      @keydown.enter.prevent="choose(results[index])" @keydown.esc.prevent="state.paletteOpen = false" />
    <div role="listbox" id="palette-options" aria-label="Commands and pages" class="max-h-[50vh] overflow-y-auto p-3">
      <button v-for="(option, i) in results" :id="'palette-' + i" :key="i" :aria-selected="index === i" role="option"
        class="flex w-full items-center gap-2 rounded px-2 py-2 text-start aria-selected:bg-hover"
        @pointermove="index = i" @click="choose(option)">
        <span class="min-w-0 flex-1 truncate">{{ option.name }}</span><span class="text-xs text-muted">{{ option.group }}</span>
        <kbd v-if="option.shortcut">{{ option.shortcut }}</kbd>
      </button>
      <p v-if="!results.length" class="p-2 text-muted">No matches</p>
    </div>
  </AppDialogRoot>
</template>
