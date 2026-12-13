<script setup lang="ts">
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { computed } from 'vue'

import { KEYABLE_FIELDS, keyableAddress, keyableFieldOf, keyframeIndexAt } from '@open-pencil/scene-graph/motion'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'
import { selectedMotionLayer } from '../model'
import IconButton from '@/components/ui/button/IconButton.vue'

import { useMotionTimeline } from './context'
import MotionTimelineSettings from './MotionTimelineSettings.vue'
import { motionTimelineStyles } from './ui'

/** Play, add a keyframe, the timecode, the timeline's settings, and folding every row. */
const { store, frameId, outline, ui, playhead, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const text = labels.messages

const allCollapsed = computed(
  () =>
    outline.value.length > 0 &&
    outline.value.every((layer) => ui.collapsed.value.has(layer.node.id))
)

// Key the selected track, or the layer's animated fields. Never toggle off an existing key.
const pending = useSceneComputed(() => {
  const node = selectedMotionLayer(store)
  if (!node) return null
  const pick = ui.pick.value
  const track = pick && pick.nodeId === node.id && pick.kind !== 'preset'
    ? keyableFieldOf(pick.address) : null
  const fields = track ? [track] : KEYABLE_FIELDS.filter(field => node.keyframeTracks[keyableAddress(field)])
  const missing = (fields.length ? fields : KEYABLE_FIELDS).filter(field => {
    const keys = node.keyframeTracks[keyableAddress(field)]?.keyframes
    return !keys || keyframeIndexAt(keys, playhead.time.value) === -1
  })
  return missing.length ? { id: node.id, fields: missing } : null
})

function addKeyframe() {
  const target = pending.value
  if (!target) return
  store.undo.runBatch(text.value.addKeyframe, () => {
    for (const field of target.fields) store.toggleLayerKeyframe(target.id, field)
  })
}

function toggleAll() {
  ui.collapsed.value = allCollapsed.value
    ? new Set()
    : new Set(outline.value.map((layer) => layer.node.id))
}
</script>

<template>
  <ToolbarRoot :class="styles.toolbar()" :aria-label="text.timeline">
    <ToolbarButton as-child>
      <IconButton
        :label="playhead.playing.value ? text.pause : text.play"
        :disabled="!frameId"
        data-test-id="motion-timeline-play"
        @click="playhead.togglePlay"
      >
        <icon-lucide-pause v-if="playhead.playing.value" class="size-3.5" />
        <icon-lucide-play v-else class="size-3.5" />
      </IconButton>
    </ToolbarButton>
    <ToolbarButton as-child>
      <IconButton :label="text.addKeyframe" :disabled="!pending" @click="addKeyframe">
        <icon-lucide-diamond-plus class="size-3.5" />
      </IconButton>
    </ToolbarButton>
    <span :class="styles.timecode()" data-test-id="motion-timeline-timecode">
      {{ playhead.timecode.value }}<span :class="styles.timecodeUnit()">ms</span>
    </span>
    <MotionTimelineSettings />
    <span :class="styles.spacer()" />
    <ToolbarButton as-child>
      <IconButton :label="allCollapsed ? text.expandAll : text.collapseAll" @click="toggleAll">
        <icon-lucide-list-collapse class="size-3.5" />
      </IconButton>
    </ToolbarButton>
  </ToolbarRoot>
</template>
