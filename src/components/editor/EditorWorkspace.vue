<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onScopeDispose, ref, toRef, useTemplateRef, watch } from 'vue'
import { X, PanelLeft, Pause, Play, RotateCcw } from 'lucide-vue-next'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { useEditorStore } from './context/document-editor'
import { linkedSelection } from '@/client/selection-link'
import { workspaceLayoutStorage } from '@/client/editor-preferences'
import { useWorkspaceCommands } from './commands'
import { requestTextLink, onShowTextLink } from './text-link'
import FontStatusBanner from '../font-status/FontStatusBanner.vue'
import EditorSettings from './EditorSettings.vue'
import { useWindowSize } from '@vueuse/core'
import { resolveEditorProfile } from '@open-pencil/core'
import { useMessages } from '@open-pencil/vue/i18n'
import IconButton from '@/components/ui/button/IconButton.vue'
import type { DesignParticipant } from '@/client/collaboration'
import type { DocumentInfo } from '../../shared/documents'
import DocumentImport from '../workspace/DocumentImport.vue'
import { useEditorFiles } from './files'
import EditorMenu from './EditorMenu.vue'
import EditorToolbar from '../toolbar/EditorToolbar.vue'
import { formatShortcut, useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useEditorKeyboard } from '@open-pencil/vue/editor/keyboard'
import CanvasSplitRoot from '../canvas/CanvasSplitRoot.vue'
import Inspector from './inspector/Inspector.vue'
import LayersPanel from '../LayersPanel.vue'
import AssetsPanel from '../assets-panel/AssetsPanel.vue'
import RenameSelectionDialog from '../selection/RenameSelectionDialog.vue'
import { provideLibraryAssetSource } from '@open-pencil/vue/controls/library-assets'
import { provideLibraryService, libraryReviewRequest, publishLibraryDialogOpen } from '../libraries/model'
import { libraryManagerOpen, libraryManagerSection } from '../libraries/model/manager'
import { libraryError } from '../libraries/feedback'
import { tv } from 'tailwind-variants'
import splitterTheme from '@/theme/splitter'
import WorkspaceHeader from '../workspace/WorkspaceHeader.vue'
import { provideClipboard } from './clipboard'
import { provideDesignChatContext } from './context/design-chat'

const { doc, hydrated, leaving } = defineProps<{
  doc: DocumentInfo; saveStatus: string; participants: DesignParticipant[]; leaving: boolean;
  hydrated: boolean; download: () => Promise<void>; error: string;
}>()
const emit = defineEmits<{ open: [document: DocumentInfo]; back: []; save: []; failed: []; pointer: [x: number, y: number]; pointerLeave: []; close: [action: () => void] }>()
const editor = useEditorStore()
const readChatContext = provideDesignChatContext(editor, () => hydrated ? doc : undefined)
const { getCommand } = useEditorCommands()
const { enabled: canUndo, run: undo } = getCommand('edit.undo')
const { enabled: canRedo, run: redo } = getCommand('edit.redo')
const previewKey = 'Mod+Alt+Enter'
const { shortcuts, notice, dismiss, convert, common } = provideClipboard(editor, () => hydrated && !leaving)
const menuLabels = useMessages('menu')
const workspace = useTemplateRef<HTMLElement>('workspace')
const actionError = ref('')
const files = useEditorFiles(editor, () => hydrated && !leaving && !!workspace.value, message => { actionError.value = message })
const { bundle, tokensOpen } = files
const TokenImportDialog = defineAsyncComponent(() => import('../variables/TokenImportDialog.vue'))
useEditorKeyboard({
  // Focus can return to the canvas before Escape closes a popover or cancels a drag.
  // Leave the selection and Preview intact until the innermost control has handled it.
  ignore: event => {
    if (event.key !== 'Escape' || !workspace.value) return false
    if (workspace.value.querySelector('[data-motion-dragging], [aria-haspopup="dialog"][aria-expanded="true"]')) return true
    for (const island of workspace.value.querySelectorAll('[data-island]')) {
      if (island.shadowRoot?.querySelector('[data-island-overlay][data-state="open"]')) return true
    }
    return false
  },
  shortcuts: [
    ...shortcuts, ...files.shortcuts, ...useWorkspaceCommands().shortcuts,
    { id: 'toggle-ui', keys: 'Mod+\\', view: true, run: () => { editor.state.showUI = !editor.state.showUI } },
    { id: 'split-right', keys: 'Mod+Shift+\\', view: true, run: () => { editor.splitPane(editor.activePaneId.value, 'horizontal') } },
    { id: 'text-link', keys: 'Mod+K', run: () => {
      if (editor.getSelectedNode()?.type !== 'TEXT') return false
      requestTextLink()
    } },
    { id: 'toggle-preview', keys: previewKey, view: true, run: () => editor.togglePlay() },
  ]
})
const editorLabels = useMessages('editor')
const panels = useMessages('panels')
const StatusesDialog = defineAsyncComponent(() => import('../statuses/StatusesDialog.vue'))
const VariablesDialog = defineAsyncComponent(() => import('../variables/VariablesDialog.vue'))
const variablesOpen = toRef(editor.state, 'variablesOpen')
const LibraryManager = defineAsyncComponent(() => import('../libraries/LibraryManagerDialog.vue'))
const PublishLibrary = defineAsyncComponent(() => import('../libraries/PublishLibraryDialog.vue'))
const LibraryReview = defineAsyncComponent(() => import('../libraries/review/LibraryUpdateReviewDialog.vue'))
const libraries = provideLibraryService(editor, doc.id)
provideLibraryAssetSource(libraries.assetSource)
watch(() => hydrated, active => {
  if (active) void libraries.refresh(editor).catch(error => { libraryError.value = String(error) })
}, { immediate: true })
function closeLibraryDialogs() {
  libraryReviewRequest.value = null
  libraryManagerOpen.value = publishLibraryDialogOpen.value = false
  libraryError.value = ''
}
onScopeDispose(closeLibraryDialogs)
watch(() => editor.state.hostRestrictions.readOnly, locked => {
  if (locked) {
    closeLibraryDialogs()
    editor.state.statusesOpen = false
  }
})
const showLeft = ref(true)
const previewing = computed(() => resolveEditorProfile(editor.state).live !== null)
const readOnly = computed(() => editor.state.hostRestrictions.readOnly)
const split = computed(() => editor.visiblePaneCount.value > 1)
const inspectorVisible = computed(() => editor.state.showUI && (!previewing.value || split.value))
const canShowLeft = computed(() => showLeft.value && inspectorVisible.value)
const { width: viewportWidth } = useWindowSize({ initialWidth: 1440 })
const inspectorWidth = computed(() => Math.min(30, Math.max(10, 25600 / viewportWidth.value)))
const handlesReady = ref(false)
watch([canShowLeft, inspectorVisible], () => {
  handlesReady.value = false
  void nextTick(() => { handlesReady.value = true })
}, { immediate: true })
const inspectorTab = ref('design')
const MotionTimeline = defineAsyncComponent(() => import('../motion/timeline/MotionTimeline.vue'))
const timelineShown = computed(() => inspectorVisible.value && inspectorTab.value === 'motion')
const previewMotion = computed(() => editor.playMotionState())
const verticalStyles = tv(splitterTheme)({ direction: 'vertical' })
const ready = ref(false)
const splitStyles = tv(splitterTheme)({ direction: 'horizontal' })
onShowTextLink(() => {
  editor.state.showUI = true
  inspectorTab.value = 'design'
})
const preparing = computed(() => !ready.value || !hydrated ||
  (editor.state.preparation && editor.state.preparation.kind !== 'font-retry'))
let fitted = false
watch([ready, () => hydrated, () => editor.state.currentPageId], async ([canvasReady, sceneReady]) => {
  if (!canvasReady || !sceneReady) return
  const controller = editor.preparationController
  const step = controller.begin({ kind: fitted ? 'page-switch' : 'document-open', phase: 'preparing-render' })
  await nextTick()
  if (step.signal.aborted) return
  if (!fitted) {
    const link = linkedSelection()
    if (link && link.documentId === doc.id) {
      const page = editor.graph.getPages().find(item => item.id === link.pageId)
      if (page && page.id !== editor.state.currentPageId) {
        await editor.switchPage(page.id)
        return
      }
      const ids = page ? link.ids.filter(id => id !== page.id && editor.graph.isDescendant(id, page.id)) : []
      if (ids.length) {
        editor.select(ids)
        editor.revealNodes(ids)
      } else editor.zoomToFit()
      if (ids.length !== link.ids.length) actionError.value = 'Some linked layers are no longer available.'
      history.replaceState(history.state, '', location.pathname + location.search)
    } else editor.zoomToFit()
  }
  fitted = true
  editor.requestRender()
  try {
    await controller.waitForPresentation(step.id, editor.state)
    step.complete()
  } catch (error) {
    if (step.signal.aborted) return
    const message = error instanceof Error ? error.message : 'Could not draw the canvas.'
    step.fail({ code: 'render-failed', message, retryable: true })
    actionError.value = message
  }
}, { flush: 'sync' })
</script>

<template>
  <div ref="workspace" class="editor">
    <WorkspaceHeader v-if="editor.state.showUI" :document-title="doc.title" :status="saveStatus" :busy="leaving" :participants
      :chat-disabled="!hydrated" :read-chat-context="readChatContext"
      :can-undo="!readOnly && canUndo" :can-redo="!readOnly && canRedo" @back="emit('back')" @undo="undo" @redo="redo"
      @close="emit('close', $event)">
      <template #menu>
        <EditorMenu :disabled="leaving || !hydrated" :files :download @failed="actionError = $event" @save="emit('save')" @back="emit('back')" />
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
    <FontStatusBanner v-if="inspectorVisible && hydrated" />
    <SplitterGroup class="workspace" direction="horizontal" auto-save-id="workspace-layout" :storage="workspaceLayoutStorage">
      <template v-if="canShowLeft">
        <SplitterPanel id="layers" :order="0" :default-size="18" :min-size="10" :max-size="30" class="flex">
          <LayersPanel>
            <template #assets><AssetsPanel :inert="readOnly" /></template>
          </LayersPanel>
        </SplitterPanel>
        <SplitterResizeHandle :disabled="!handlesReady" :class="splitStyles.handle()" aria-label="Resize navigation">
          <div :class="splitStyles.divider()" />
        </SplitterResizeHandle>
      </template>
      <SplitterPanel id="canvas" :order="1" :min-size="30" class="flex min-h-0 min-w-0">
        <SplitterGroup direction="vertical" class="flex-1">
          <SplitterPanel id="stage" :order="0" :min-size="40" class="canvas-panel flex min-h-0 min-w-0">
            <CanvasSplitRoot @ready="ready = true" @failed="emit('failed')" @open-lint="inspectorTab = 'lint'"
              @pointer="(x: number, y: number) => emit('pointer', x, y)" @pointer-leave="emit('pointerLeave')" />
            <EditorToolbar v-if="editor.state.showUI && ready && !previewing && !readOnly" @failed="actionError = $event" />
            <div v-if="preparing && !error" data-test-id="canvas-preparation"
              class="absolute inset-0 z-40 grid place-items-center bg-panel text-sm text-muted" role="status">
              {{ hydrated ? 'Preparing canvas…' : 'Loading design…' }}
            </div>
            <div v-if="previewing && !split" class="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-panel px-2 py-1 shadow-lg">
              <span class="truncate px-1">{{ doc.title }}</span>
              <IconButton v-if="previewMotion" data-property="preview-motion"
                :label="previewMotion === 'playing' ? editorLabels.pausePreview : editorLabels.playPreview"
                @click="editor.togglePlayMotion()">
                <Pause v-if="previewMotion === 'playing'" :size="14" />
                <Play v-else :size="14" />
              </IconButton>
              <IconButton data-property="preview-reset" label="Reset preview" @click="editor.resetPlay()"><RotateCcw :size="14" /></IconButton>
              <IconButton label="Exit preview" @click="editor.stopPlay()"><X :size="14" /></IconButton>
            </div>
          </SplitterPanel>
          <template v-if="timelineShown">
            <SplitterResizeHandle data-test-id="motion-timeline-splitter-handle"
              :class="verticalStyles.handle()" aria-label="Resize timeline">
              <div :class="verticalStyles.divider()" />
            </SplitterResizeHandle>
            <SplitterPanel id="timeline" :order="1" :default-size="30" :min-size="12" :max-size="60"
              class="flex min-h-0" :inert="readOnly">
              <MotionTimeline />
            </SplitterPanel>
          </template>
        </SplitterGroup>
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
          <Inspector v-model:tab="inspectorTab" @open-variables="variablesOpen = true" />
        </SplitterPanel>
      </template>
    </SplitterGroup>
    <div v-if="notice" role="status" class="clipboard-notice">
      <span>{{ notice.message }}</span>
      <button v-if="notice.offer?.current()" class="font-medium underline" @click="convert">{{ menuLabels.pasteAsLayers }}</button>
      <IconButton size="sm" :label="common.dismiss" @click="dismiss"><X class="size-4" /></IconButton>
    </div>
    <RenameSelectionDialog v-if="!readOnly" />
    <LibraryManager v-if="libraryManagerOpen" v-model="libraryManagerOpen" :initial-section="libraryManagerSection" />
    <PublishLibrary v-if="publishLibraryDialogOpen" />
    <LibraryReview />
    <p v-if="libraryError" role="alert" class="clipboard-notice">{{ libraryError }} <button @click="libraryError = ''">Dismiss</button></p>
    <EditorSettings v-if="editor.settingsOpen.value" />
    <DocumentImport ref="importer" @open="emit('open', $event)" />
    <TokenImportDialog v-if="bundle && !readOnly" v-model:open="tokensOpen" :bundle />
    <StatusesDialog v-if="editor.state.statusesOpen && !readOnly" />
    <VariablesDialog v-if="variablesOpen" v-model:open="variablesOpen" />
  </div>
</template>
