<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { hitTestIssueMarkers } from '@open-pencil/core/canvas'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import { PlayIslands, useCanvasInput } from '@open-pencil/vue/canvas'
import { useCanvasDrop } from '@open-pencil/vue/canvas/drop'
import { useCanvasIssueMarkers } from '@open-pencil/vue/canvas/issues'
import { useCanvas } from '@open-pencil/vue/canvas/surface'
import { useTextEdit } from '@open-pencil/vue/canvas/text-edit'
import { useDesignMenus } from '@/components/editor/clipboard'
import { toolCursor } from '@open-pencil/vue/editor/tool-cursor'
import { ContextMenuContent, ContextMenuPortal, ContextMenuRoot } from 'reka-ui'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import IssueMarkerTooltip from '@/components/design-check/IssueMarkerTooltip.vue'
import CanvasMenuItems from './CanvasMenuItems.vue'
import DesignChatMenuItem from './DesignChatMenuItem.vue'
import { useDesignChatContext } from './context/design-chat'
import { useEditorStore } from './context/document-editor'
import { useWorkspaceChrome, type FloatingChatContext } from '../workspace/workspace-chrome'

const { showRulers } = defineProps<{ showRulers: boolean }>()
const emit = defineEmits<{ ready: []; failed: []; openLint: []; pointer: [x: number, y: number]; pointerLeave: [] }>()
const editor = useEditorStore()
const contextPoint = shallowRef<{ x: number; y: number }>()
const { canvasMenu } = useDesignMenus(() => contextPoint.value)
const { hosted } = useWorkspaceChrome()
const readChatContext = useDesignChatContext()
const chatContext = shallowRef<FloatingChatContext>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const drawn = shallowRef<ViewportTransform | null>(null)

const surface = useCanvas(canvas, editor, {
  get showRulers() { return showRulers },
  onReady: () => emit('ready'),
  onFailed: () => emit('failed'),
  onFrame: (view) => { drawn.value = view },
})

const { cursorOverride } = useCanvasInput(canvas, editor, surface.hitTestSectionTitle,
  surface.hitTestComponentLabel, surface.hitTestFrameTitle)
useTextEdit(canvas, editor)
const { isDraggingOver } = useCanvasDrop(canvas, editor)
const { detailMarker, cursor: markerCursor } = useCanvasIssueMarkers(canvas, editor, {
  hitTest: (x, y) => hitTestIssueMarkers(surface.getRenderer()?.issueMarkers ?? [], x, y),
  onHover: (marker) => editor.designCheck.highlightMarker(marker?.nodeIds ?? null),
  onActivate: (marker) => {
    const ids = marker.direction ? marker.nodeIds.slice(0, 1) : marker.nodeIds
    editor.designCheck.openMarker(ids)
    if (marker.direction) editor.revealNodes(ids)
    emit('openLint')
  },
})
const cursor = computed(() => markerCursor.value ?? toolCursor(editor.state.activeTool, cursorOverride.value))
watch(() => showRulers, () => editor.requestRepaint())
function trackPointer(event: PointerEvent) {
  const bounds = canvas.value?.getBoundingClientRect()
  if (!bounds) return
  const point = editor.screenToCanvas(event.clientX - bounds.left, event.clientY - bounds.top)
  emit('pointer', point.x, point.y)
}

function onCanvasContextMenu(event: MouseEvent) {
  contextPoint.value = undefined
  const bounds = canvas.value?.getBoundingClientRect()
  if (!bounds || event.target !== canvas.value) {
    if (hosted.value) chatContext.value = readChatContext()
    return
  }
  const { x, y } = editor.screenToCanvas(event.clientX - bounds.left, event.clientY - bounds.top)
  contextPoint.value = { x, y }
  const hit = editor.selectAtPoint(x, y, surface.getRenderer())
  if (!hit) editor.exitContainers()
  if (hosted.value) chatContext.value = readChatContext(hit ? [...editor.state.selectedIds] : [])
}

function onMenuOpen(open: boolean) {
  if (open) chatContext.value ??= readChatContext()
  else chatContext.value = undefined
}
</script>

<template>
  <ContextMenuRoot @update:open="onMenuOpen">
    <AppContextMenuTrigger class="canvas-target" @contextmenu="onCanvasContextMenu">
      <canvas ref="canvas" class="canvas" :style="{ cursor }" @pointermove="trackPointer" @pointerleave="emit('pointerLeave')" />
      <PlayIslands :view="editor.state" :canvas="canvas" :drawn="drawn" />
      <IssueMarkerTooltip :marker="detailMarker" :canvas="canvas" />
      <div v-if="isDraggingOver" class="pointer-events-none absolute inset-0 grid place-items-center border-2 border-panel-focus bg-panel/65">
        Drop an image
      </div>
    </AppContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent class="menu">
        <CanvasMenuItems :entries="canvasMenu" />
        <DesignChatMenuItem :context="chatContext" />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
