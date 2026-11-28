<script setup lang="ts">
import { computed } from 'vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import type { DocumentInfo } from '@/shared/documents'

const { design, busy } = defineProps<{ design: DocumentInfo; busy: boolean }>()
const emit = defineEmits<{
  open: []; rename: []; duplicate: []; star: []; trash: []; restore: []; purge: []
}>()

const timestamp = computed(() => design.deletedAt ?? design.updatedAt)
const date = computed(() => timestamp.value
  ? new Date(timestamp.value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  : '')
</script>

<template>
  <article class="relative rounded focus-within:bg-hover hover:bg-hover">
    <button
      v-if="!design.deletedAt"
      type="button"
      class="absolute inset-0 z-10 rounded focus-visible:-outline-offset-2"
      :aria-label="'Open ' + design.title"
      :disabled="busy"
      @click="emit('open')"
    />
    <PanelItemRow class="min-h-9 px-2" :ui="{ content: 'gap-2', rail: 'relative z-20' }">
      <icon-lucide-file-pen-line class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
      <div class="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
        <h3 class="min-w-0 truncate text-sm font-medium" :title="design.title">{{ design.title }}</h3>
        <time v-if="date" :datetime="timestamp ?? undefined" class="text-xs text-muted">
          {{ design.deletedAt ? 'Deleted' : 'Modified' }} {{ date }}
        </time>
      </div>
      <template #rail>
        <template v-if="design.deletedAt">
          <IconButton label="Restore" :disabled="busy" @click="emit('restore')"><icon-lucide-rotate-ccw class="size-3.5" /></IconButton>
          <IconButton v-if="design.canPurge" class="text-error hover:text-error" label="Delete permanently" :disabled="busy" @click="emit('purge')"><icon-lucide-trash-2 class="size-3.5" /></IconButton>
        </template>
        <template v-else>
          <IconButton label="Rename" :disabled="busy" @click="emit('rename')"><icon-lucide-pencil class="size-3.5" /></IconButton>
          <IconButton label="Duplicate" :disabled="busy" @click="emit('duplicate')"><icon-lucide-copy class="size-3.5" /></IconButton>
          <IconButton label="Move to trash" :disabled="busy" @click="emit('trash')"><icon-lucide-trash-2 class="size-3.5" /></IconButton>
          <IconButton :label="design.starred ? 'Remove from starred' : 'Add to starred'" :active="design.starred" :disabled="busy" toggle @click="emit('star')">
            <icon-lucide-star class="size-3.5" :class="{ 'fill-current': design.starred }" />
          </IconButton>
        </template>
      </template>
    </PanelItemRow>
  </article>
</template>
