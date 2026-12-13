<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { errorMessage } from '@open-pencil/std/errors'
import { loadEditorPreferences } from '@/client/editor-preferences'
import type { DocumentInfo } from '@/shared/documents'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialog, AppDialogCancel, AppFormDialog } from '@/components/ui/dialog'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

const emit = defineEmits<{ open: [document: DocumentInfo]; imported: [] }>()
const picker = ref<HTMLInputElement>()
const busy = ref(false)
const urlOpen = ref(false)
const address = ref('')
const error = ref('')
const results = shallowRef<{ name: string; document?: DocumentInfo; error?: string }[]>([])
const report = ref(false)
const progress = ref('')

function choose(doc: DocumentInfo) {
  report.value = false
  emit('open', doc)
}

async function openFiles(files: File[]) {
  if (busy.value || !files.length) return
  busy.value = true
  results.value = []
  report.value = true
  try {
    await loadEditorPreferences()
    for (const file of files) {
      progress.value = 'Opening ' + file.name + '…'
      try {
        const { importDesign } = await import('@/client/import-design')
        const document = await importDesign(file)
        results.value = [...results.value, { name: file.name, document }]
      } catch (cause) {
        results.value = [...results.value, { name: file.name, error: errorMessage(cause) }]
      }
    }
    if (results.value.length === 1 && results.value[0].document) choose(results.value[0].document)
    else if (results.value.some(item => item.document)) emit('imported')
  } finally {
    busy.value = false
    progress.value = ''
  }
}

function picked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  void openFiles(files)
}

async function openURL() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const { fromAddress, importDesign } = await import('@/client/import-design')
    const doc = await importDesign(await fromAddress(address.value.trim()))
    urlOpen.value = false
    choose(doc)
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    busy.value = false
  }
}

defineExpose({
  busy, openFiles, pick: () => picker.value?.click(),
  promptURL() { address.value = error.value = ''; urlOpen.value = true },
})
</script>

<template>
  <input ref="picker" hidden multiple type="file"
    accept=".fig,.pen,.sketch,.drawio,.dio,.drawio.png,.drawio.svg,.mmd,.mermaid,.html,.htm,.xhtml,.md,.markdown" @change="picked">
  <AppDialog :open="report" heading="Import designs" :show-close="!busy" :ui="{ content: 'design-chrome' }"
    @update:open="!busy && (report = $event)">
    <p v-if="progress" role="status" class="truncate">{{ progress }}</p>
    <p v-else-if="results.some(item => item.document)" class="text-muted">Imported designs are saved in your library.</p>
    <div v-for="(item, index) in results" :key="index" class="flex items-center justify-between gap-3 py-1.5">
      <span class="min-w-0 break-all">{{ item.name }}
        <span v-if="item.error" role="alert" class="block text-error">{{ item.error }}</span>
      </span>
      <AppButton v-if="item.document" :aria-label="'Open ' + item.name" :disabled="busy" @click="choose(item.document)">Open</AppButton>
    </div>
    <template #footer><AppDialogCancel :disabled="busy">Done</AppDialogCancel></template>
  </AppDialog>
  <AppFormDialog :open="urlOpen" heading="Open from URL" description="Use a direct public HTTPS link to a FIG file up to 8 MiB."
    :ui="{ content: 'design-chrome' }" :error @update:open="!busy && (urlOpen = $event)" @submit="openURL">
    <AppFormField v-slot="{ id }" label="Address">
      <AppInput :id v-model="address" :readonly="busy" autofocus placeholder="https://example.com/design.fig" />
    </AppFormField>
    <template #footer>
      <AppDialogCancel :disabled="busy">Cancel</AppDialogCancel>
      <AppButton type="submit" color="primary" variant="solid" :disabled="busy || !address.trim()">{{ busy ? 'Opening…' : 'Open' }}</AppButton>
    </template>
  </AppFormDialog>
</template>
