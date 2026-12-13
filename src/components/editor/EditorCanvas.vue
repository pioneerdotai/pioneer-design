<script setup lang="ts">
import { ContextMenuPortal, ContextMenuRoot, ContextMenuContent, ContextMenuItem, PopoverContent, PopoverPortal } from 'reka-ui'
import { computed, inject, onUnmounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import IconLucideAlignHorizontalSpaceBetween from '~icons/lucide/align-horizontal-space-between'
import IconLucideAlignVerticalSpaceBetween from '~icons/lucide/align-vertical-space-between'
import IconLucidePanelBottom from '~icons/lucide/panel-bottom'
import IconLucidePanelLeft from '~icons/lucide/panel-left'
import IconLucidePanelRight from '~icons/lucide/panel-right'
import IconLucidePanelTop from '~icons/lucide/panel-top'

import { resolveEditorProfile } from '@open-pencil/core'
import {
  AUTO_LAYOUT_PADDING_EDITOR_OFFSET_X,
  AUTO_LAYOUT_PADDING_EDITOR_OFFSET_Y,
  COMPONENT_LABEL_ICON_GAP,
  COMPONENT_LABEL_ICON_SIZE,
  SECTION_TITLE_GAP,
  SECTION_TITLE_HEIGHT
} from '@open-pencil/core/constants'
import { screenToWorld, worldToScreen, type ViewportTransform } from '@open-pencil/core/geometry'
import { PlayIslands, useCanvasInput } from '@open-pencil/vue/canvas'
import { fileDrop } from './files'
import { useCanvasDrop } from '@open-pencil/vue/canvas/drop'
import { useEyedropperLoupe } from '@open-pencil/vue/canvas/eyedropper'
import type { PlacedStatusLabel } from '@open-pencil/core/canvas'
import { useCanvasStatusLabels } from '@open-pencil/vue/canvas/statuses'
import StatusLabelMenu from '../statuses/StatusLabelMenu.vue'
import { useCanvasIssueMarkers } from '@open-pencil/vue/canvas/issues'
import { useCanvasVirtualReference } from '@open-pencil/vue/canvas/overlays'
import { useCanvas } from '@open-pencil/vue/canvas/surface'
import { useTextEdit } from '@open-pencil/vue/canvas/text-edit'
import { toolCursor } from '@open-pencil/vue/editor/tool-cursor'
import { autoLayoutValueAnchor, type AutoLayoutValueField } from '@open-pencil/vue/shared/input'

import { createCanvasContextSelection } from './canvas/context-selection'
import { requestTextLink } from './text-link'
import SpecInsertMenu from '../spec/SpecInsertMenu.vue'
import SelectionToolbar from '../figjam/SelectionToolbar.vue'
import CanvasEyedropperLoupe from '@/components/canvas/CanvasEyedropperLoupe.vue'
import CanvasMinimap from '@/components/canvas/minimap/CanvasMinimap.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

import CanvasLabelEditor from '../canvas/labels/CanvasLabelEditor.vue'
import { canvasLabelPresentation } from '../canvas/labels/presentation'
import NumberField from '../inputs/NumberField.vue'
import { hitTestIssueMarkers } from '@open-pencil/core/canvas'
import { useMessages } from '@open-pencil/vue/i18n'
import { editorPreferences } from '@/client/editor-preferences'
import { useDesignMenus } from './clipboard'
import IssueMarkerTooltip from '@/components/design-check/IssueMarkerTooltip.vue'
import CanvasMenuItems from './CanvasMenuItems.vue'
import DesignChatMenuItem from './DesignChatMenuItem.vue'
import { useDesignChatContext } from './context/design-chat'
import { usePresence } from './context/presence'
import { useEditorStore } from './context/document-editor'
import { useWorkspaceChrome, type FloatingChatContext } from '../workspace/workspace-chrome'

const { paneId } = defineProps<{ paneId: string }>()
const emit = defineEmits<{ ready: []; failed: []; openLint: []; pointer: [x: number, y: number]; pointerLeave: [] }>()
const store = useEditorStore()
const { following, stop: stopFollowing } = usePresence()
const collaboration = useMessages('collaboration')
const contextPoint = shallowRef<{ x: number; y: number }>()
const { canvasMenu } = useDesignMenus(() => contextPoint.value)
const { hosted } = useWorkspaceChrome()
const readChatContext = useDesignChatContext()
const chatContext = shallowRef<FloatingChatContext>()
const sceneCanvasRef = ref<HTMLCanvasElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const isActivePane = computed(() => store.activePaneId.value === paneId)
const area = useTemplateRef<HTMLElement>('area')

function activatePane() {
  store.setActivePane(paneId)
}

const getRenderState = () => store.getPaneRenderState(paneId)
/** This pane's view: its pan, zoom, page, and whether it previews. */
const paneView = computed(getRenderState)
const paneProfile = computed(() => resolveEditorProfile(paneView.value))
const onViewportResize = (width: number, height: number) => {
  store.resizePane(paneId, width, height)
  if (isActivePane.value) store.setViewportSize(width, height)
}
// The layout moved the canvas on screen: pan the other way so the drawing stays where it was.
const onViewportMove = (dx: number, dy: number) =>
  store.shiftPane(paneId, -dx, -dy)

/** The pan and zoom of the scene's last drawn frame, which preview islands follow. */
const drawnView = shallowRef<ViewportTransform | null>(null)
/** Where popovers on the canvas are placed: the drawn frame, or the live view before one is drawn. */
const overlayView = computed(() => drawnView.value ?? paneView.value)

let detachCanvas: (() => void) | null = null
onUnmounted(() => detachCanvas?.())
function canvasReady() {
  emit('ready')
  detachCanvas ??= store.preparationController.attachCanvas()
}

useCanvas(sceneCanvasRef, store, {
  layer: 'scene',
  onFrame: (view) => {
    drawnView.value = view
  },
  onReady: canvasReady,
  onFailed: error => {
    store.preparationController.failCanvas(new Error('The canvas could not start', { cause: error }))
    emit('failed')
  },
  showRulers: false,
  getRenderState,
  onViewportResize,
  onViewportMove,
})
const {
  getRenderer: getOverlayRenderer,
  hitTestSectionTitle,
  hitTestComponentLabel,
  hitTestFrameTitle,
  hitTestStatusLabel,
} = useCanvas(canvasRef, store, {
  layer: 'overlays',
  // The scene canvas reports a canvas that cannot start.
  onFailed: () => undefined,
  get showRulers() {
    return (
      store.state.showUI &&
      store.state.showRulers &&
      paneProfile.value.editChrome &&
      paneProfile.value.rulers
    )
  },
  getRenderState,
  onViewportResize
})
const { selectAtContextPoint, contextTarget } = createCanvasContextSelection(
  canvasRef,
  store,
  getOverlayRenderer
)
const {
  drag,
  startCanvasLabelEdit,
  cursorOverride,
  canvasLabelEdit,
  updateCanvasLabelEdit,
  commitCanvasLabelEdit,
  cancelCanvasLabelEdit,
  autoLayoutValueEdit,
  updateAutoLayoutValueEdit,
  commitAutoLayoutValueEdit,
  cancelAutoLayoutValueEdit,
  cleanupInteractions
} = useCanvasInput(
  canvasRef,
  store,
  hitTestSectionTitle,
  hitTestComponentLabel,
  hitTestFrameTitle,
  (x, y) => { if (isActivePane.value) emit('pointer', x, y) },
  activatePane,
  () => isActivePane.value,
  () => editorPreferences.zoomSpeed
)

watch(isActivePane, (active) => {
  if (!active) cleanupInteractions()
})
onUnmounted(cleanupInteractions)

const statusLabel = shallowRef<PlacedStatusLabel | null>(null)
const { cursor: statusCursor } = useCanvasStatusLabels(canvasRef, store, {
  hitTest: (x, y) => paneProfile.value.edits && !store.state.hostRestrictions.readOnly ? hitTestStatusLabel(x, y) : null,
  onActivate(label) {
    activatePane()
    statusLabel.value = label
  },
})
watch(() => [store.state.currentPageId, isActivePane.value, store.state.hostRestrictions.readOnly], () => {
  statusLabel.value = null
})

const { detailMarker, cursor: markerCursor } = useCanvasIssueMarkers(canvasRef, store, {
  hitTest: (x, y) => hitTestIssueMarkers(getOverlayRenderer()?.issueMarkers ?? [], x, y),
  onHover: (marker) => store.designCheck.highlightMarker(marker?.nodeIds ?? null),
  onActivate: (marker) => {
    activatePane()
    const ids = marker.direction ? marker.nodeIds.slice(0, 1) : marker.nodeIds
    store.designCheck.openMarker(ids)
    if (marker.direction) store.revealNodes(ids)
    emit('openLint')
  },
})

useTextEdit(canvasRef, store, {
  isEnabled: () => isActivePane.value,
  addLink: requestTextLink
})
const { isDraggingOver } = useCanvasDrop(canvasRef, store, activatePane)
const dropFiles = inject(fileDrop)
function drop(event: DragEvent) {
  const files = event.dataTransfer?.files
  const canvas = canvasRef.value
  if (!files?.length || !canvas || !dropFiles) return
  // Leave component drags to the SDK. Handle file drops exactly once, including
  // diagrams embedded in PNG/SVG that the image handler would flatten.
  event.preventDefault()
  event.stopImmediatePropagation()
  isDraggingOver.value = false
  activatePane()
  if (!paneProfile.value.edits) return
  const bounds = canvas.getBoundingClientRect()
  dropFiles([...files], store.screenToCanvas(event.clientX - bounds.left, event.clientY - bounds.top))
}

const valueFieldIcons = {
  paddingTop: IconLucidePanelTop,
  paddingRight: IconLucidePanelRight,
  paddingBottom: IconLucidePanelBottom,
  paddingLeft: IconLucidePanelLeft
} satisfies Record<Exclude<AutoLayoutValueField, 'itemSpacing'>, Component>

const canvasLabelEditNode = computed(() => {
  const edit = canvasLabelEdit.value
  return edit ? store.graph.getNode(edit.nodeId) : null
})
const canvasLabelEditAnchor = computed(() => {
  const node = canvasLabelEditNode.value
  if (!node) return null
  const origin = store.graph.getAbsolutePosition(node.id)
  // The view the reference projects through, so screen-sized offsets match the drawn frame.
  const view = overlayView.value
  const { zoom } = view
  const kind = canvasLabelEdit.value?.kind
  // The canvas starts an upright label on a whole screen pixel; the field starts on the same one.
  const screen = worldToScreen(view, origin)
  const abs = screenToWorld(view, { x: Math.round(screen.x), y: Math.round(screen.y) })
  // A component's name starts after its diamond, which keeps its screen size at any zoom.
  if (kind === 'component-label')
    return { x: abs.x + (COMPONENT_LABEL_ICON_SIZE + COMPONENT_LABEL_ICON_GAP) / zoom, y: abs.y }
  // A section inside another draws its title inside its top-left corner instead of above it.
  const nested = node.parentId && store.graph.closest(node.parentId, (n) => n.type === 'SECTION')
  if (kind === 'section-title' && nested) {
    const inset = SECTION_TITLE_GAP / zoom
    return {
      x: abs.x + inset,
      y: abs.y + inset + (SECTION_TITLE_HEIGHT + SECTION_TITLE_GAP) / zoom
    }
  }
  return { x: abs.x, y: abs.y }
})
const canvasLabelEditReference = useCanvasVirtualReference(
  canvasRef,
  overlayView,
  canvasLabelEditAnchor
)
const canvasLabelEditPresentation = computed(() =>
  canvasLabelPresentation(store, canvasLabelEditNode.value ?? null, canvasLabelEdit.value?.kind)
)

const valueEditorAnchor = computed(() => {
  const edit = autoLayoutValueEdit.value
  return edit ? autoLayoutValueAnchor(store, edit.nodeId, edit.field, edit.gap) : null
})
const valueEditorReference = useCanvasVirtualReference(canvasRef, overlayView, valueEditorAnchor)
const valueEditorIcon = computed(() => {
  const edit = autoLayoutValueEdit.value
  if (!edit) return IconLucidePanelTop
  if (edit.field !== 'itemSpacing') return valueFieldIcons[edit.field]
  return store.graph.getNode(edit.nodeId)?.layoutMode === 'VERTICAL'
    ? IconLucideAlignVerticalSpaceBetween
    : IconLucideAlignHorizontalSpaceBetween
})

// An overview of the page, as editing chrome: hidden with the interface and where nothing is edited.
const minimapShown = computed(
  () =>
    editorPreferences.showMinimap &&
    store.state.showUI &&
    paneProfile.value.editChrome &&
    paneProfile.value.minimap
)

const eyedropperLoupe = useEyedropperLoupe(store, canvasRef, () => isActivePane.value)

// The eyedropper's loupe stands in for the cursor while it shows.
const cursor = computed(() =>
  eyedropperLoupe.visible.value
    ? 'none'
    : toolCursor(
        store.state.activeTool,
        markerCursor.value ?? statusCursor.value ?? cursorOverride.value
      )
)

const menu = useMessages('menu')
watch(() => [store.state.showUI, store.state.showRulers], () => store.requestRepaint())

function onCanvasContextMenu(event: MouseEvent) {
  if (event.target !== canvasRef.value || !canvasRef.value) return
  activatePane()
  selectAtContextPoint(event)
  const rect = canvasRef.value.getBoundingClientRect()
  contextPoint.value = store.screenToCanvas(event.clientX - rect.left, event.clientY - rect.top)
  if (contextTarget.value === 'canvas' && store.state.activeTool !== 'COMMENT') store.exitContainers()
  if (hosted.value) chatContext.value = readChatContext(contextTarget.value === 'layer' ? [...store.state.selectedIds] : [])
}

function removeGuide() {
  const guide = store.state.guides.selected
  if (!guide || store.state.hostRestrictions.readOnly) return
  store.removeGuide(guide.ownerId, guide.guideId)
  store.setSelectedGuide(null)
}

function onMenuOpen(open: boolean) {
  if (open) chatContext.value ??= readChatContext()
  else chatContext.value = undefined
}
function renameSelectedSection() {
  const section = store.getSelectedNode()
  if (section?.type === 'SECTION') startCanvasLabelEdit('section-title', section)
}
</script>

<template>
  <ContextMenuRoot :modal="false" @update:open="onMenuOpen">
    <AppContextMenuTrigger as-child @contextmenu.capture="onCanvasContextMenu">
      <div
        ref="area"
        dir="ltr"
        data-test-id="canvas-area"
        :data-pane-id="paneId"
        :data-active-pane="isActivePane ? 'true' : 'false'"
        class="canvas-area relative min-h-0 min-w-0 flex-1 overflow-hidden"
        @pointerdown.capture="activatePane"
        @focusin.capture="activatePane"
        @wheel.capture="activatePane"
        @dragenter.capture="activatePane"
      >
        <canvas
          ref="sceneCanvasRef"
          :data-pane-id="paneId"
          data-test-id="scene-canvas-element"
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 size-full outline-none"
        />
        <canvas
          ref="canvasRef"
          :data-pane-id="paneId"
          data-test-id="canvas-element"
          @drop.capture="drop"
          @pointerdown.capture="stopFollowing"
          @wheel.capture="stopFollowing"
          @pointerleave="emit('pointerLeave')"
          tabindex="-1"
          :style="{ cursor }"
          class="canvas absolute inset-0 block size-full touch-none outline-none"
        />
        <PlayIslands :view="paneView" :drawn="drawnView" :canvas="canvasRef" />
        <div v-if="isDraggingOver" class="pointer-events-none absolute inset-0 grid place-items-center border-2 border-panel-focus bg-panel/65">
          Drop files here
        </div>
        <div v-if="isActivePane && following" data-test-id="following"
          class="pointer-events-none absolute inset-0 z-10 flex items-start justify-center border-2 border-primary pt-3">
          <div class="pointer-events-auto flex max-w-[90%] items-center gap-3 rounded-lg border border-border bg-panel px-3 py-2 text-xs text-surface shadow-md">
            <span class="truncate">{{ collaboration.followingPerson({ name: following.name }) }}</span>
            <button type="button" class="shrink-0 cursor-pointer font-semibold text-primary hover:underline" @click="stopFollowing">
              {{ collaboration.stopFollowingShort }}
            </button>
          </div>
        </div>
        <StatusLabelMenu :label="statusLabel" :canvas="canvasRef" @close="statusLabel = null" />
        <IssueMarkerTooltip :marker="detailMarker" :canvas="canvasRef" />
        <CanvasEyedropperLoupe :loupe="eyedropperLoupe" />
        <CanvasLabelEditor
          :edit="canvasLabelEdit"
          :presentation="canvasLabelEditPresentation"
          :reference="canvasLabelEditReference"
          @update="updateCanvasLabelEdit"
          @commit="commitCanvasLabelEdit"
          @cancel="cancelCanvasLabelEdit"
        />
        <SpecInsertMenu v-if="isActivePane && !store.state.hostRestrictions.readOnly" :canvas="canvasRef" :view="overlayView" />
        <SelectionToolbar v-if="isActivePane && paneProfile.edits && paneProfile.editChrome"
          :canvas="canvasRef" :view="overlayView" :hidden="!!drag || !!canvasLabelEdit"
          @rename-section="renameSelectedSection" />
        <AppPopoverRoot :open="!!autoLayoutValueEdit">
          <PopoverPortal>
            <PopoverContent
              v-if="autoLayoutValueEdit && valueEditorReference"
              :reference="valueEditorReference"
              side="top"
              align="center"
              :side-offset="AUTO_LAYOUT_PADDING_EDITOR_OFFSET_Y"
              :align-offset="AUTO_LAYOUT_PADDING_EDITOR_OFFSET_X"
              :collision-padding="8"
              :class="['z-50 w-20 p-1', floatingSurface, motionStyles.floating]"
              data-test-id="auto-layout-value-editor"
              @keydown.escape.prevent="cancelAutoLayoutValueEdit"
              @open-auto-focus.prevent
            >
              <NumberField
                :model-value="autoLayoutValueEdit.value"
                :min="0"
                :step="1"
                data-test-id="auto-layout-value-input"
                @update:model-value="updateAutoLayoutValueEdit"
                @commit="(value: number) => commitAutoLayoutValueEdit(value)"
                @editing-change="
                  (editing: boolean) =>
                    !editing &&
                    autoLayoutValueEdit &&
                    commitAutoLayoutValueEdit(autoLayoutValueEdit.value)
                "
              >
                <template #icon>
                  <component :is="valueEditorIcon" class="size-3.5" />
                </template>
              </NumberField>
            </PopoverContent>
          </PopoverPortal>
        </AppPopoverRoot>
        <CanvasMinimap v-if="minimapShown" :view="paneView" :area="area" />
      </div>
    </AppContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent class="menu">
        <ContextMenuItem v-if="contextTarget === 'guide'" class="menu-row" data-test-id="context-remove-guide"
          :disabled="store.state.hostRestrictions.readOnly" @select="removeGuide">{{ menu.removeGuide }}</ContextMenuItem>
        <template v-else>
          <CanvasMenuItems :entries="canvasMenu" />
          <DesignChatMenuItem :context="chatContext" />
        </template>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
