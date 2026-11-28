<script setup lang="ts">
import { computed } from 'vue'
import { resolveEditorProfile } from '@open-pencil/core'
import { useEditor } from '@open-pencil/vue'
import { ToolbarRoot } from '@open-pencil/vue/primitives/Toolbar'
import { toolIcons } from '@/components/icons'
import InsertIconButton from '@/components/icon-picker/InsertIconButton.vue'
import DesktopToolbar from './DesktopToolbar.vue'
import { useToolLabels } from './labels'
import { DEFAULT_TOOLBAR_LAYOUT, toolbarItems, toolbarLayoutFor } from './layout'
import { toolShortcutLabels } from './shortcuts'

const emit = defineEmits<{ failed: [message: string] }>()
const editor = useEditor()
const labels = useToolLabels()
const profile = computed(() => resolveEditorProfile(editor.state))
const shortcuts = computed(() => toolShortcutLabels(profile.value.toolKeys))
const items = computed(() => {
  const keepLayout = editor.state.documentKind === 'design' && profile.value.edits
  const layout = toolbarLayoutFor(DEFAULT_TOOLBAR_LAYOUT, profile.value.tools, keepLayout)
  return toolbarItems(layout, labels.value, shortcuts.value)
})
const tools = computed(() => items.value.flatMap((item) => item.kind === 'tool' ? [item.tool] : []))
</script>

<template>
  <ToolbarRoot :tools="tools" v-slot="{ activeTool, flyoutSelections, side, align, actions }">
    <DesktopToolbar :items="items" :active-tool="activeTool" :flyout-selections="flyoutSelections"
      :tool-icons="toolIcons" :tool-labels="labels" :tool-shortcuts="shortcuts" :side :align
      @set-tool="actions.setTool">
      <template #action="{ side: dockSide, align: dockAlign }">
        <InsertIconButton :side="dockSide" :align="dockAlign" @failed="emit('failed', $event)" />
      </template>
    </DesktopToolbar>
  </ToolbarRoot>
</template>
