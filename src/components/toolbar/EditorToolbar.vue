<script setup lang="ts">
import { computed } from 'vue'
import { resolveEditorProfile } from '@open-pencil/core'
import { useEditorStore } from '@/components/editor/context/document-editor'
import { editorPreferences, setEditorPreference } from '@/client/editor-preferences'
import { DEFAULT_TOOLBAR_DOCK, useToolbarCanvasRoom } from './position'
import ToolbarContextMenu from './ToolbarContextMenu.vue'
import ToolbarLayoutEditor from '../settings/toolbar/ToolbarLayoutEditor.vue'
import { AppDialogRoot, AppDialogHeader, AppDialogFooter } from '../ui/dialog'
import AppButton from '../ui/button/AppButton.vue'
import { useMessages } from '@open-pencil/vue/i18n'
import { ToolbarRoot } from '@open-pencil/vue/primitives/Toolbar'
import { toolIcons } from '@/components/icons'
import InsertIconButton from '@/components/icon-picker/InsertIconButton.vue'
import DesktopToolbar from './DesktopToolbar.vue'
import { useToolLabels } from './labels'
import { DEFAULT_TOOLBAR_LAYOUT, normalizeToolbarLayout, toolbarItems, toolbarLayoutFor } from './layout'
import { toolShortcutLabels } from './shortcuts'

const emit = defineEmits<{ failed: [message: string] }>()
const editor = useEditorStore()
const settings = useMessages('settings')
const layoutPreference = computed({
  get() {
    const saved = editorPreferences.toolbarLayout
    return saved ? normalizeToolbarLayout(saved.groups, saved.hidden) : DEFAULT_TOOLBAR_LAYOUT
  },
  set(value) { setEditorPreference('toolbarLayout', value) },
})
const dock = computed(() => editorPreferences.toolbarDock)
useToolbarCanvasRoom(editor, dock)
function resetLayout() {
  setEditorPreference('toolbarLayout', null)
  setEditorPreference('toolbarDock', { ...DEFAULT_TOOLBAR_DOCK })
}
const labels = useToolLabels()
const profile = computed(() => resolveEditorProfile(editor.state))
const shortcuts = computed(() => toolShortcutLabels(profile.value.toolKeys))
const items = computed(() => {
  const keepLayout = editor.state.documentKind === 'design' && profile.value.edits
  const layout = toolbarLayoutFor(layoutPreference.value, profile.value.tools, keepLayout)
  return toolbarItems(layout, labels.value, shortcuts.value)
})
const tools = computed(() => items.value.flatMap((item) => item.kind === 'tool' ? [item.tool] : []))
</script>

<template>
  <ToolbarRoot :tools="tools" :side="dock.side" :align="dock.align"
    @update:side="setEditorPreference('toolbarDock', { ...dock, side: $event })"
    @update:align="setEditorPreference('toolbarDock', { ...dock, align: $event })" v-slot="{ activeTool, flyoutSelections, side, align, actions }">
    <ToolbarContextMenu dockable>
    <DesktopToolbar :items="items" :active-tool="activeTool" :flyout-selections="flyoutSelections"
      :tool-icons="toolIcons" :tool-labels="labels" :tool-shortcuts="shortcuts" :side :align
      @set-tool="actions.setTool">
      <template #action="{ side: dockSide, align: dockAlign }">
        <InsertIconButton :side="dockSide" :align="dockAlign" @failed="emit('failed', $event)" />
      </template>
      <template #hidden="{ side: hiddenSide, align: hiddenAlign }">
        <InsertIconButton v-if="!items.some(item => item.kind === 'action')" anchored :side="hiddenSide" :align="hiddenAlign" @failed="emit('failed', $event)" />
      </template>
    </DesktopToolbar>
    </ToolbarContextMenu>
  </ToolbarRoot>
  <AppDialogRoot v-model:open="editor.state.toolbarSettingsOpen" size="md" :aria-describedby="undefined">
    <AppDialogHeader :heading="settings.customizeToolbar" />
    <div class="min-h-0 overflow-y-auto p-3">
      <ToolbarLayoutEditor v-model="layoutPreference" />
    </div>
    <AppDialogFooter>
      <AppButton data-test-id="toolbar-reset" @click="resetLayout">Reset toolbar</AppButton>
      <AppButton @click="editor.state.toolbarSettingsOpen = false">Done</AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
