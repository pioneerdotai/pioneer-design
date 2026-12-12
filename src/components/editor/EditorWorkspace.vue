<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { X, PanelLeft, Play, RotateCcw } from 'lucide-vue-next'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { useEditor } from '@open-pencil/vue'
import { useWindowSize } from '@vueuse/core'
import { resolveEditorProfile } from '@open-pencil/core'
import { useMessages } from '@open-pencil/vue/i18n'
import IconButton from '@/components/ui/button/IconButton.vue'
import type { DesignParticipant } from '@/client/collaboration'
import type { DocumentInfo } from '../../shared/documents'
import EditorMenu from './EditorMenu.vue'
import EditorToolbar from '../toolbar/EditorToolbar.vue'
import { formatShortcut, useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useEditorKeyboard } from '@open-pencil/vue/editor/keyboard'
import EditorCanvas from './EditorCanvas.vue'
import Inspector from './inspector/Inspector.vue'
import LayersPanel from '../LayersPanel.vue'
import AssetThumbnail from '../assets-panel/AssetThumbnail.vue'
import { tv } from 'tailwind-variants'
import splitterTheme from '@/theme/splitter'
import WorkspaceHeader from '../workspace/WorkspaceHeader.vue'
import { provideClipboard } from './clipboard'
import { provideDesignChatContext } from './context/design-chat'

const { doc, hydrated, leaving } = defineProps<{
  doc: DocumentInfo; saveStatus: string; participants: DesignParticipant[]; leaving: boolean;
  hydrated: boolean; download?: () => Promise<void>; error: string;
}>()
const emit = defineEmits<{ back: []; save: []; failed: []; pointer: [x: number, y: number]; pointerLeave: []; close: [action: () => void] }>()
const editor = useEditor()
const readChatContext = provideDesignChatContext(editor, () => hydrated ? doc : undefined)
const { getCommand } = useEditorCommands()
const { enabled: canUndo, run: undo } = getCommand('edit.undo')
const { enabled: canRedo, run: redo } = getCommand('edit.redo')
const previewKey = 'Mod+Alt+Enter'
const { shortcuts, notice, dismiss, convert, common } = provideClipboard(editor, () => hydrated && !leaving)
const menuLabels = useMessages('menu')
useEditorKeyboard({ shortcuts: [
  ...shortcuts,
  { id: 'toggle-preview', keys: previewKey, view: true, run: () => editor.togglePlay() },
] })
const editorLabels = useMessages('editor')
const panels = useMessages('panels')
const VariablesDialog = defineAsyncComponent(() => import('../variables/VariablesDialog.vue'))
const variablesOpen = ref(false)
const showLeft = ref(true)
const previewing = computed(() => resolveEditorProfile(editor.state).live !== null)
const readOnly = computed(() => editor.state.hostRestrictions.readOnly)
const canShowLeft = computed(() => showLeft.value && !previewing.value)
const inspectorVisible = computed(() => !previewing.value)
const { width: viewportWidth } = useWindowSize({ initialWidth: 1440 })
const inspectorWidth = computed(() => Math.min(30, Math.max(10, 25600 / viewportWidth.value)))
const handlesReady = ref(false)
watch([canShowLeft, inspectorVisible], () => {
  handlesReady.value = false
  void nextTick(() => { handlesReady.value = true })
}, { immediate: true })
const showRulers = ref(true)
const inspectorTab = ref('design')
const actionError = ref('')
const ready = ref(false)
const splitStyles = tv(splitterTheme)({ direction: 'horizontal' })
const assets = computed(() => {
  void editor.state.sceneVersion
  return Array.from(editor.graph.getAllNodes()).filter((layer) => layer.type === 'COMPONENT')
})

let fitted = false
watch([ready, () => hydrated], ([canvasReady, sceneReady]) => {
  if (!canvasReady || !sceneReady || fitted) return
  fitted = true
  if (doc.hasContent) editor.zoomToFit()
})
</script>

<template>
  <div class="editor">
    <WorkspaceHeader :document-title="doc.title" :status="saveStatus" :busy="leaving" :participants
      :chat-disabled="!hydrated" :read-chat-context="readChatContext"
      :can-undo="!readOnly && canUndo" :can-redo="!readOnly && canRedo" @back="emit('back')" @undo="undo" @redo="redo"
      @close="emit('close', $event)">
      <template #menu>
        <EditorMenu :disabled="leaving" :download @failed="actionError = $event" @save="emit('save')" @back="emit('back')" />
      </template>
      <template v-if="!previewing" #navigation-toggle>
        <IconButton class="shrink-0" :label="showLeft ? 'Hide navigation panel' : 'Show navigation panel'"
          size="sm" side="bottom" aria-controls="layers" :disabled="leaving"
          @click="showLeft = !showLeft">
          <PanelLeft class="size-4" />
        </IconButton>
      </template>
    </WorkspaceHeader>
    <p v-if="error" class="error" role="alert">{{ error }} <button @click="emit('save')">Retry</button></p>
    <p v-if="actionError" role="status" class="error">{{ actionError }} <button @click="actionError = ''">Dismiss</button></p>
    <SplitterGroup class="workspace" direction="horizontal">
      <template v-if="canShowLeft">
        <SplitterPanel id="layers" :order="0" :default-size="18" :min-size="10" :max-size="30" class="flex">
          <LayersPanel>
            <template #assets>
              <div class="flex flex-col gap-1 px-2 py-2">
                <p v-if="!assets.length" class="px-1.5 text-muted">No local components</p>
                <button v-for="component in assets" :key="component.id" :disabled="readOnly"
                  class="flex min-w-0 items-center gap-2 rounded p-1 text-start hover:bg-hover"
                  @click="editor.createInstanceFromComponent(component.id)">
                  <AssetThumbnail :node-id="component.id" :alt="component.name" :size="40" />
                  <span class="truncate">{{ component.name }}</span>
                </button>
              </div>
            </template>
          </LayersPanel>
        </SplitterPanel>
        <SplitterResizeHandle :disabled="!handlesReady" :class="splitStyles.handle()" aria-label="Resize navigation">
          <div :class="splitStyles.divider()" />
        </SplitterResizeHandle>
      </template>
      <SplitterPanel id="canvas" :order="1" :min-size="30" class="canvas-panel">
        <EditorCanvas :show-rulers="showRulers" @ready="ready = true" @failed="emit('failed')" @open-lint="inspectorTab = 'lint'"
          @pointer="(x, y) => emit('pointer', x, y)" @pointer-leave="emit('pointerLeave')" />
        <EditorToolbar v-if="ready && !previewing && !readOnly" @failed="actionError = $event" />
        <p v-if="!ready" class="status">Loading canvas…</p>
        <div v-if="previewing" class="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-panel px-2 py-1 shadow-lg">
          <span class="truncate px-1">{{ doc.title }}</span>
          <IconButton label="Reset preview" @click="editor.resetPlay()"><RotateCcw :size="14" /></IconButton>
          <IconButton label="Exit preview" @click="editor.stopPlay()"><X :size="14" /></IconButton>
        </div>
      </SplitterPanel>
      <template v-if="inspectorVisible">
        <SplitterResizeHandle :disabled="!handlesReady" :class="splitStyles.handle()" aria-label="Resize inspector">
          <div :class="splitStyles.divider()" />
        </SplitterResizeHandle>
        <SplitterPanel id="inspector" :order="2" :default-size="inspectorWidth" :min-size="10" :max-size="30" class="flex flex-col overflow-hidden">
          <div class="flex h-10 shrink-0 items-center justify-end gap-1 border-b border-border bg-panel px-2">
            <IconButton :label="panels.variables" @click="variablesOpen = true"><icon-lucide-variable class="size-3.5" /></IconButton>
            <IconButton data-test-id="editor-start-preview" :label="editorLabels.startPreview({ shortcut: formatShortcut(previewKey) ?? '' })" @click="editor.startPlay()"><Play :size="14" /></IconButton>
          </div>
          <Inspector v-model:tab="inspectorTab" v-model:show-rulers="showRulers" @open-variables="variablesOpen = true" />
        </SplitterPanel>
      </template>
    </SplitterGroup>
    <div v-if="notice" role="status" class="clipboard-notice">
      <span>{{ notice.message }}</span>
      <button v-if="notice.offer?.current()" class="font-medium underline" @click="convert">{{ menuLabels.pasteAsLayers }}</button>
      <IconButton size="sm" :label="common.dismiss" @click="dismiss"><X class="size-4" /></IconButton>
    </div>
    <VariablesDialog v-if="variablesOpen" v-model:open="variablesOpen" />
  </div>
</template>
