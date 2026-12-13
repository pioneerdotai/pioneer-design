<script setup lang="ts">
import { MOTION_PRESET_KINDS, type MotionPreset } from '@open-pencil/scene-graph/motion'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'
import AppPicker from '@/components/ui/select/AppPicker.vue'
import type { SceneNode } from '@open-pencil/scene-graph'

import { useEditorStore } from '@/components/editor/context/document-editor'
import { timelineUI } from '@/components/motion/model'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'
import { motionPanelStyles } from './ui'

/** The presets a layer applies, each opening its page from the row. */
const { node } = defineProps<{ node: SceneNode | null }>()

const store = useEditorStore()
const ui = timelineUI(store)
const { messages, presetLabel } = useMotionLabels()
const styles = motionPanelStyles()

const common = useMessages('common')
// Scene nodes keep their identity across edits. Track the list itself on every scene change.
const animations = useSceneComputed(() => node?.motionPresets ?? [])
const presets = useSceneComputed(() => MOTION_PRESET_KINDS
  .filter(kind => kind !== 'text_stagger' || node?.type === 'TEXT')
  .filter(kind => kind !== 'path' || !!node?.strokes.length)
  .map(kind => ({ value: kind, label: presetLabel({ kind }) })))

function add(value: string) {
  const kind = presets.value.find(item => item.value === value)?.value
  if (!node || !kind) return
  const index = node.motionPresets.length
  const preset: MotionPreset = { kind, settings: {}, offset: store.state.motionPlayhead?.time ?? 0 }
  store.updateNodeWithUndo(node.id, { motionPresets: [...node.motionPresets, preset] }, messages.value.addAnimation)
  ui.pick.value = { kind: 'preset', nodeId: node.id, index }
}

function remove(index: number) {
  if (!node) return
  ui.pick.value = null
  store.updateNodeWithUndo(
    node.id,
    { motionPresets: node.motionPresets.toSpliced(index, 1) },
    messages.value.removeAnimation
  )
}
</script>

<template>
  <PanelSection :label="messages.animations" :empty="!animations.length">
    <template v-if="node" #actions>
      <AppPicker :heading="messages.addAnimation" :items="presets" :search-placeholder="common.search"
        :empty-label="common.noResults" :close-label="common.close" @select="add">
        <template #trigger>
          <IconButton :label="messages.addAnimation" data-test-id="motion-add-preset">
            <icon-lucide-plus class="size-3.5" />
          </IconButton>
        </template>
      </AppPicker>
    </template>
    <PanelItemRow v-for="(preset, index) in animations" :key="index">
      <button
        type="button"
        :class="styles.animation()"
        @click="node && (ui.pick.value = { kind: 'preset', nodeId: node.id, index })"
      >
        <icon-lucide-wand-sparkles :class="styles.animationIcon()" />
        <span :class="styles.animationName()">{{ presetLabel(preset) }}</span>
      </button>
      <template #rail="{ removeClass }">
        <IconButton :label="messages.removeAnimation" :class="removeClass" @click="remove(index)">
          <icon-lucide-minus class="size-3" />
        </IconButton>
      </template>
    </PanelItemRow>
    <template #emptyAction>
      <AppPlaceholder
        size="compact"
        :fill="false"
        :label="node ? messages.noAnimations : messages.pickLayer"
      />
    </template>
  </PanelSection>
</template>
