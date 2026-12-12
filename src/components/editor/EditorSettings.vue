<script setup lang="ts">
import { computed, ref } from 'vue'
import { WEB_FONT_PROVIDER_IDS, WEB_FONT_PROVIDER_LABELS } from '@open-pencil/core/text'
import { useMessages } from '@open-pencil/vue/i18n'
import { editorPreferences as preferences, setEditorPreference } from '@/client/editor-preferences'
import { zoomSpeeds } from '@/shared/editor-preferences'
import { localFontAccessState, requestLocalFontAccess } from '@/client/editor-fonts'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogRoot from '@/components/ui/dialog/AppDialogRoot.vue'
import AppDialogHeader from '@/components/ui/dialog/AppDialogHeader.vue'
import AppDialogBody from '@/components/ui/dialog/AppDialogBody.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { useEditorStore } from './context/document-editor'

const editor = useEditorStore()
const settings = useMessages('settings')
const fonts = useMessages('fonts')
const common = useMessages('common')
const access = ref(localFontAccessState())
const requesting = ref(false)
const speeds = zoomSpeeds.map(value => ({ value, label: value + '×' }))
const snapping = computed(() => ({
  geometry: settings.value.snapToGeometry,
  objects: settings.value.snapToObjects,
  pixelGrid: settings.value.snapToPixelGrid,
}))
async function localFonts() {
  requesting.value = true
  try {
    await requestLocalFontAccess()
    access.value = localFontAccessState()
  } catch {
    access.value = 'denied'
  } finally {
    requesting.value = false
  }
}
</script>

<template>
  <AppDialogRoot v-model:open="editor.settingsOpen.value" data-test-id="editor-settings">
    <AppDialogHeader :heading="settings.editing" :description="settings.snappingDescription" />
    <AppDialogBody>
      <div class="grid gap-3 text-sm">
        <label v-for="(label, key) in snapping" :key="key" class="flex items-center justify-between">
          {{ label }}
          <AppSwitch :model-value="editor.state.snappingPreferences[key]" :label
            @update:model-value="editor.state.snappingPreferences = { ...editor.state.snappingPreferences, [key]: $event }" :data-test-id="'settings-snap-' + key" />
        </label>
        <div class="flex items-center justify-between">
          {{ settings.zoomSpeed }}
          <div class="w-28">
            <AppSelect :label="settings.zoomSpeed" :model-value="preferences.zoomSpeed" :options="speeds"
              data-test-id="settings-zoom-speed" @update:model-value="setEditorPreference('zoomSpeed', Number($event))" />
          </div>
        </div>
        <h3 class="border-t border-border pt-3 font-medium">{{ fonts.settingsTitle }}</h3>
        <div class="flex items-center justify-between gap-3">
          <span>{{ fonts.localFonts }}</span>
          <AppButton size="sm" :disabled="requesting || access === 'unsupported'" @click="localFonts">
            {{ access === 'unsupported' ? common.unavailable : access === 'granted' ? common.enabled :
              access === 'denied' ? fonts.localFontAccessNotGranted : fonts.systemFontAccess }}
          </AppButton>
        </div>
        <label class="flex items-center justify-between">
          {{ fonts.onlineFonts }}
          <AppSwitch :model-value="preferences.onlineFonts" :label="fonts.onlineFonts" data-test-id="settings-online-fonts"
            @update:model-value="setEditorPreference('onlineFonts', $event)" />
        </label>
        <div class="grid grid-cols-2 gap-x-6 gap-y-3 ps-3" :inert="!preferences.onlineFonts"
          :class="{ 'opacity-50': !preferences.onlineFonts }">
          <label v-for="id in WEB_FONT_PROVIDER_IDS" :key="id" class="flex items-center justify-between">
            {{ WEB_FONT_PROVIDER_LABELS[id] }}
            <AppSwitch :model-value="preferences.fontProviders[id]" :label="WEB_FONT_PROVIDER_LABELS[id]"
              :data-test-id="'settings-font-' + id"
              @update:model-value="setEditorPreference('fontProviders', { ...preferences.fontProviders, [id]: $event })" />
          </label>
        </div>
      </div>
    </AppDialogBody>
  </AppDialogRoot>
</template>
