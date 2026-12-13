<script setup lang="ts">
import { useLibraryService } from '@/components/libraries/model'
import { sumBy } from 'es-toolkit'
import { computed } from 'vue'

import { isLibraryCollection } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/components/editor/context/document-editor'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

const emit = defineEmits<{ openDialog: [] }>()

const editor = useEditorStore()
const libraries = useLibraryService()
const copies = useSceneComputed(() => {
  void editor.state.sceneVersion
  return editor.getCollections().filter(isLibraryCollection)
})
const localCollections = useSceneComputed(() => {
  void editor.state.sceneVersion
  return editor.getCollections().filter((collection) => !isLibraryCollection(collection))
})
const collectionCount = computed(() => localCollections.value.length)
const variableCount = computed(() =>
  sumBy(localCollections.value, (collection) => collection.variableIds.length)
)
const hasVariables = computed(() => variableCount.value > 0)
const panels = useMessages('panels')
</script>

<template>
  <PanelSection :label="panels.variables" :empty="!hasVariables && !copies.length">
    <template #actions>
      <IconButton :label="panels.openVariables" @click="emit('openDialog')">
        <icon-lucide-square-arrow-out-up-right class="size-3.5" />
      </IconButton>
    </template>
    <div v-if="hasVariables" class="mt-1 text-2xs text-muted">
      {{ variableCount }} / {{ collectionCount }}
    </div>
    <div v-else class="mt-1 text-2xs text-muted">{{ panels.noLocalVariables }}</div>
    <p v-for="copy in copies" :key="copy.id" class="mt-1 truncate text-2xs text-muted" data-test-id="library-collection">
      {{ libraries.collectionSources.value.get(copy.key ?? '') ?? 'Library' }} · {{ copy.name }}
    </p>
  </PanelSection>
</template>
