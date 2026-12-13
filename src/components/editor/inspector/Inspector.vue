<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { isGeneratedFrame, layerResizes } from '@open-pencil/scene-graph/generated'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { tv } from 'tailwind-variants'
import propertiesTabsTheme from '@/theme/panel/properties-tabs'
import IconSection from '@/components/properties/IconSection.vue'
import LayerTypeMenu from '@/components/properties/LayerTypeMenu.vue'
import FramePresetSelect from '@/components/properties/frame-presets/FramePresetSelect.vue'
import FramePresetsSection from '@/components/properties/frame-presets/FramePresetsSection.vue'
import ConnectorSection from '@/components/figjam/connector/ConnectorSection.vue'
import ShapeWithTextSection from '@/components/figjam/shape-with-text/ShapeWithTextSection.vue'
import StickySection from '@/components/figjam/sticky/StickySection.vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { getNodeEditCapability } from '@open-pencil/core'
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useEditorStore } from '../context/document-editor'
import { usePropertyBinding } from '@/components/properties/component-properties/usePropertyBinding'
import PropertyBoundField from '@/components/properties/component-properties/PropertyBoundField.vue'
import InstanceUpdateAction from '@/components/properties/component-properties/instance-update/InstanceUpdateAction.vue'
import RetainedPanel from '@/components/properties/panel/RetainedPanel.vue'
import SpecSection from '@/components/spec/SpecSection.vue'
import { openLibraryReview, useLibraryService } from '@/components/libraries/model'
import { useMessages } from '@open-pencil/vue/i18n'
import AppearanceSection from '@/components/properties/AppearanceSection.vue'
import ConstraintsSection from '@/components/properties/constraints/ConstraintsSection.vue'
import EffectsSection from '@/components/properties/EffectsSection.vue'
import ExportSection from '@/components/properties/ExportSection.vue'
import FillSection from '@/components/properties/FillSection.vue'
import LayoutGridSection from '@/components/properties/layout/guides/LayoutGridSection.vue'
import LayoutSection from '@/components/properties/layout/LayoutSection.vue'
import MaskSection from '@/components/properties/MaskSection.vue'
import DocumentSection from '@/components/properties/DocumentSection.vue'
import PageSection from '@/components/properties/PageSection.vue'
import PositionSection from '@/components/properties/PositionSection.vue'
import ScaleSection from '@/components/properties/ScaleSection.vue'
import SelectionColorsSection from '@/components/properties/selection/SelectionColorsSection.vue'
import StrokeSection from '@/components/properties/stroke/StrokeSection.vue'
import StatusSection from '@/components/statuses/StatusSection.vue'
import StatusesSection from '@/components/statuses/StatusesSection.vue'
import VariablesSection from '@/components/properties/VariablesSection.vue'
import { COMPONENT_TYPES, sceneNodeIcon } from '@/components/icons'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import ZoomDropdown from '../ZoomDropdown.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import BehaviourPanel from '@/components/properties/component-properties/behaviour/BehaviourPanel.vue'
import PropertyBindButton from '@/components/properties/component-properties/PropertyBindButton.vue'
import TextContentControl from '@/components/properties/text-content/TextContentControl.vue'
import TypographySection from '@/components/properties/TypographySection.vue'
import TextContentSection from '@/components/properties/text-content/TextContentSection.vue'
import ComponentPropertiesSection from '@/components/properties/component-properties/ComponentPropertiesSection.vue'
import ComponentPropertyListSection from '@/components/properties/component-properties/ComponentPropertyListSection.vue'
import SlotAuthoringSection from '@/components/properties/component-properties/slot/SlotAuthoringSection.vue'
import VariantAuthoringSection from '@/components/properties/component-properties/variant/VariantAuthoringSection.vue'
import SelectionLayoutSection from '@/components/properties/selection/SelectionLayoutSection.vue'
import SelectionActionsControl from '@/components/properties/SelectionActionsControl.vue'

const emit = defineEmits<{ openVariables: [] }>()
const editor = useEditorStore()
const libraryService = useLibraryService()
const swapBinding = usePropertyBinding('INSTANCE_SWAP')
const swapLinked = computed(() => !!swapBinding.definition.value)
function openSelectedInstanceReview() {
  const instance = node.value
  if (instance?.type !== 'INSTANCE' || !instance.componentId) return
  const component = editor.graph.getNode(instance.componentId)
  const identity = component?.librarySource?.identity
  if (!identity) return
  openLibraryReview({
    libraryId: identity.libraryId,
    assetKey: identity.assetKey,
    instanceIds: [instance.id],
    initialInstanceId: instance.id
  })
}
const { getCommand } = useEditorCommands()
const goToMainComponent = getCommand('selection.goToMainComponent')
const detachInstance = getCommand('selection.detachInstance')
const MotionPanel = defineAsyncComponent(() => import('@/components/motion/panel/MotionPanel.vue'))
const motionMessages = useMessages('panels/motion')
const panels = useMessages('panels')
const checkMessages = useMessages('design-check')
const tabStyles = tv(propertiesTabsTheme)()
const CodePanel = defineAsyncComponent(() => import('../code/CodePanel.vue'))
const DesignCheckPanel = defineAsyncComponent(() => import('@/components/design-check/DesignCheckPanel.vue'))
const active = defineModel<string>('tab', { required: true })
const selected = computed(() => {
  void editor.state.sceneVersion
  return [...editor.state.selectedIds].flatMap((id) => editor.getNode(id) ?? [])
})
const node = computed(() => selected.value.length === 1 ? selected.value[0] : undefined)
const isFrameTool = computed(() => editor.state.activeTool === 'FRAME' && !selected.value.length)
const canAddVariant = computed(() => node.value && getNodeEditCapability(editor.graph, node.value.id).editable)
const supportsLayoutGuides = computed(() => selected.value.length &&
  selected.value.every((layer) => ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'].includes(layer.type)))
const freeStyle = computed(() => selected.value.every((layer) => !isGeneratedFrame(layer)))
const container = computed(() => node.value && ['FRAME', 'GROUP', 'SECTION'].includes(node.value.type))

</script>

<template>
  <aside class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel" aria-label="Design inspector">
    <TabsRoot v-model="active" class="flex min-h-0 flex-1 flex-col">
      <TabsList :class="tabStyles.list()">
        <TabsTrigger value="design" :class="tabStyles.trigger()">{{ panels.design }}</TabsTrigger>
        <TabsTrigger value="motion" data-test-id="properties-tab-motion" :class="tabStyles.trigger()">
          <icon-lucide-diamond :class="tabStyles.icon()" aria-hidden="true" />
          <span class="sr-only @[13rem]/tabs:not-sr-only">{{ motionMessages.motion }}</span>
        </TabsTrigger>
        <TabsTrigger value="code" :class="tabStyles.trigger()" aria-label="Code">
          <icon-lucide-code :class="tabStyles.icon()" />
        </TabsTrigger>
        <TabsTrigger value="lint" :class="tabStyles.trigger()" :aria-label="checkMessages.tab">
          <icon-lucide-list-checks :class="tabStyles.icon()" />
        </TabsTrigger>
        <ZoomDropdown />
      </TabsList>

      <TabsContent value="design" :inert="editor.state.hostRestrictions.readOnly" class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin">
        <FramePresetsSection v-if="isFrameTool" />
        <RetainedPanel :active="!isFrameTool && selected.length > 0">
          <div :data-test-id="node ? 'design-panel-single' : 'design-panel-multi'">
          <PanelHeader :component="node && COMPONENT_TYPES.has(node.type)">
            <template #icon>
              <LayerTypeMenu v-if="node && container && !isGeneratedFrame(node)" :node :icon="sceneNodeIcon(node)" />
              <component :is="sceneNodeIcon(node)" v-else-if="node" class="size-3.5" />
              <icon-lucide-layers v-else class="size-3.5" />
            </template>
            <span role="heading" aria-level="2"><PropertyBoundField v-if="swapLinked" field="INSTANCE_SWAP" compact />
              <template v-else>{{ node?.name ?? selected.length + ' selected' }}</template></span>
            <template #actions>
              <IconButton v-if="node && (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET')"
                :label="panels.addVariant" :disabled="!canAddVariant" @click="editor.addVariant(node.id)">
                <icon-lucide-diamond-plus class="size-3.5" />
              </IconButton>
              <TextContentControl v-if="node?.type === 'TEXT'" :node-id="node.id" :text="node.text" />
              <PropertyBindButton v-if="node?.type === 'INSTANCE'" field="INSTANCE_SWAP" />
              <SelectionActionsControl :show-boolean-operations="selected.length > 1" />
              <template v-if="node?.type === 'INSTANCE'">
                <InstanceUpdateAction :node :editor :service="libraryService" @review="openSelectedInstanceReview" />
                <IconButton :label="goToMainComponent.label" @click="goToMainComponent.run()">
                  <icon-lucide-crosshair class="size-3.5" />
                </IconButton>
                <IconButton :label="detachInstance.label" @click="detachInstance.run()">
                  <icon-lucide-unlink class="size-3.5" />
                </IconButton>
              </template>
            </template>
          </PanelHeader>
          <TextContentSection v-if="node?.type === 'TEXT'" :node-id="node.id" />
          <StatusSection />
          <ComponentPropertiesSection v-if="selected.length > 1 || node?.type === 'INSTANCE'" />
          <VariantAuthoringSection v-if="node?.type === 'COMPONENT_SET' || (node?.parentId && editor.getNode(node.parentId)?.type === 'COMPONENT_SET')" />
          <ComponentPropertyListSection />
          <SlotAuthoringSection />
          <BehaviourPanel v-if="node" />
          <FramePresetSelect v-if="node?.type === 'FRAME' && !readIcon(node)" />
          <IconSection />
          <StickySection />
          <SpecSection v-if="node?.type === 'SPEC'" :node-id="node.id" @code="active = 'code'" />
          <ShapeWithTextSection />
          <ConnectorSection />
          <PositionSection v-if="node?.type !== 'CONNECTOR'" />
          <SelectionLayoutSection v-if="selected.length > 1" />
          <ConstraintsSection />
          <LayoutSection v-if="!node || (node.type !== 'CONNECTOR' && layerResizes(node))" />
          <ScaleSection v-if="editor.state.activeTool === 'SCALE'" />
          <template v-if="freeStyle">
            <AppearanceSection />
            <MaskSection />
            <TypographySection v-if="selected.some((layer) => layer.type === 'TEXT')" />
            <FillSection />
            <StrokeSection />
            <EffectsSection />
            <SelectionColorsSection />
          </template>
          <LayoutGridSection v-if="supportsLayoutGuides" />
          <ExportSection />
          </div>
        </RetainedPanel>
        <template v-if="!isFrameTool && !selected.length">
          <PageSection />
          <StatusesSection />
          <DocumentSection v-if="!editor.state.hostRestrictions.readOnly" />
          <VariablesSection @open-dialog="emit('openVariables')" />
          <ExportSection />
        </template>
      </TabsContent>
      <TabsContent value="motion" :inert="editor.state.hostRestrictions.readOnly" class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin">
        <MotionPanel />
      </TabsContent>
      <TabsContent value="code" class="min-h-0 flex-1 overflow-auto">
        <CodePanel />
      </TabsContent>
      <TabsContent value="lint" class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <DesignCheckPanel v-if="active === 'lint'" :active="true" />
      </TabsContent>
    </TabsRoot>
  </aside>
</template>
