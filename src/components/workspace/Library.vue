<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, shallowRef } from 'vue'
import { PenTool, Search, Trash2 } from 'lucide-vue-next'
import { AlertDialogCancel, AlertDialogDescription, AlertDialogTitle } from 'reka-ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import {
  AppAlertDialogRoot, AppDialogBody, AppDialogCancel, AppDialogFooter, AppFormDialog, useDialogUI,
} from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { api } from '@/client/client-api'
import { limit, maxTitleLength, type DocumentAction, type DocumentInfo } from '@/shared/documents'
import DesignFileRow from './DesignFileRow.vue'
import { loadEditorPreferences } from '@/client/editor-preferences'
import WorkspaceHeader from './WorkspaceHeader.vue'
import { provideWorkspaceChrome } from './workspace-chrome'

type Section = 'designs' | 'trash'
type Sort = 'modified' | 'title' | 'star'
type Confirmation = { kind: 'trash' | 'purge'; design: DocumentInfo }

provideWorkspaceChrome()
const Editor = defineAsyncComponent(() => import('../editor/Editor.vue'))
const documents = ref<DocumentInfo[]>([])
const active = shallowRef<DocumentInfo>()
const error = ref('')
const busy = ref(false)
const loaded = ref(false)
const section = ref<Section>('designs')
const sections = [
  { value: 'designs', label: 'All designs', icon: PenTool },
  { value: 'trash', label: 'Trash', icon: Trash2 },
] as const
const sectionTitle = computed(() => section.value === 'trash' ? 'Trash' : 'All designs')
const dialogUI = useDialogUI()
const query = ref('')
const sort = ref<Sort>('modified')
const title = ref('')
const form = ref<{ kind: 'create' } | { kind: 'rename'; design: DocumentInfo }>()
const confirmation = ref<Confirmation>()
const picker = ref<HTMLInputElement>()
const sortOptions = computed<{ value: Sort; label: string; disabled?: boolean }[]>(() => [
  { value: 'modified', label: section.value === 'trash' ? 'Recently deleted' : 'Recently modified' },
  { value: 'title', label: 'Name' },
  { value: 'star', label: 'Starred first', disabled: section.value === 'trash' },
])

const visible = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return documents.value
    .filter((design) => Boolean(design.deletedAt) === (section.value === 'trash') &&
      design.title.toLocaleLowerCase().includes(term))
    .sort((first, second) => {
      if (sort.value === 'title') return first.title.localeCompare(second.title)
      if (sort.value === 'star' && first.starred !== second.starred) return Number(second.starred) - Number(first.starred)
      const firstDate = first.deletedAt ?? first.updatedAt ?? ''
      const secondDate = second.deletedAt ?? second.updatedAt ?? ''
      return secondDate.localeCompare(firstDate)
    })
})

async function reload() {
  documents.value = await (await api('documents?includeTrash=1')).json()
  loaded.value = true
}

async function run(action: () => Promise<void>) {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    await action()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

function selectSection(next: Section) {
  if (section.value === next) return
  section.value = next
  query.value = ''
  if (next === 'trash' && sort.value === 'star') sort.value = 'modified'
}

function open(design: DocumentInfo) {
  void run(async () => {
    await loadEditorPreferences()
    const info: DocumentInfo = await (await api(`documents/${design.id}`)).json()
    if (info.deletedAt) throw new Error('Design is in the trash.')
    active.value = info
  })
}

async function create(file?: File) {
  await loadEditorPreferences()
  if (file && (!/\.fig$/i.test(file.name) || file.size > limit)) throw new Error('Select a .fig file up to 8 MiB.')
  const name = (file ? file.name.replace(/\.fig$/i, '').slice(0, maxTitleLength) : title.value).trim()
  if (!name) throw new Error('Enter a design name.')
  if (file) {
    const { openFig } = await import('@/client/fig')
    await openFig(await file.arrayBuffer())
  }
  const doc: DocumentInfo = await (await api('documents?' + new URLSearchParams({ title: name }), {
    method: 'POST',
    body: file,
    headers: file ? { 'Content-Type': 'application/octet-stream' } : undefined,
  })).json()
  form.value = undefined
  selectSection('designs')
  query.value = ''
  active.value = doc
}

async function mutate(design: DocumentInfo, operation: DocumentAction | { action: 'purge' }) {
  const purging = operation.action === 'purge'
  await api(`documents/${design.id}?revision=${design.revision}`, purging ? { method: 'DELETE' } : {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operation),
  })
}

function change(design: DocumentInfo, action: DocumentAction) {
  void run(async () => {
    await mutate(design, action)
    await reload()
  })
}

function newDesign() {
  active.value = undefined
  error.value = ''
  title.value = 'Untitled'
  form.value = { kind: 'create' }
}

function rename(design: DocumentInfo) {
  error.value = ''
  title.value = design.title
  form.value = { kind: 'rename', design }
}

function submitForm() {
  const current = form.value
  if (!current) return
  void run(async () => {
    if (current.kind === 'create') {
      await create()
      return
    }
    await mutate(current.design, { action: 'rename', title: title.value.trim() })
    form.value = undefined
    await reload()
  })
}

function confirm() {
  const current = confirmation.value
  if (!current) return
  void run(async () => {
    await mutate(current.design, { action: current.kind })
    confirmation.value = undefined
    await reload()
  })
}

function requestConfirmation(kind: Confirmation['kind'], design: DocumentInfo) {
  error.value = ''
  confirmation.value = { kind, design }
}

function dismissDialog(open: boolean, dialog: 'form' | 'confirmation') {
  if (open || busy.value) return
  if (dialog === 'form') form.value = undefined
  else confirmation.value = undefined
  error.value = ''
}

function selectTitle(event: FocusEvent) {
  if (event.target instanceof HTMLInputElement) event.target.select()
}

function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void run(() => create(file))
}

function closeApp(close: () => void) {
  close()
}

function back() {
  active.value = undefined
  void run(reload)
}

onMounted(() => {
  void loadEditorPreferences()
  run(reload)
})
</script>

<template>
  <Suspense v-if="active">
    <Editor :doc="active" @back="back" />
    <template #fallback><p class="design-chrome status text-sm" role="status">Opening design…</p></template>
  </Suspense>
  <div v-else class="design-chrome flex h-full flex-col overflow-hidden bg-canvas">
    <WorkspaceHeader :busy="busy" @close="closeApp" />
    <div class="design-library-layout flex min-h-0 flex-1 max-sm:flex-col">
      <aside class="flex shrink-0 flex-col border-b border-border bg-panel sm:w-[clamp(11rem,18%,17rem)] sm:border-e sm:border-b-0">
        <nav class="flex flex-col gap-1 px-2 py-1.5" aria-label="Design library">
          <div class="flex items-center gap-1">
            <AppButton class="flex-1 justify-start text-sm" color="primary" variant="solid" :disabled="busy" @click="newDesign">
              <icon-lucide-plus class="size-3.5" aria-hidden="true" /> New design
            </AppButton>
            <AppButton class="size-7 shrink-0 p-0" aria-label="Import .fig" title="Import .fig"
              :disabled="busy" @click="picker?.click()">
              <icon-lucide-folder-open class="size-3.5" aria-hidden="true" />
            </AppButton>
            <input ref="picker" hidden type="file" accept=".fig" @change="importFile">
          </div>
          <div class="mt-2 flex flex-col gap-1" role="group" aria-labelledby="design-library-sections">
            <h2 id="design-library-sections" class="px-2 py-1 text-xs font-medium text-muted">Library</h2>
            <AppButton
              v-for="item in sections"
              :key="item.value"
              class="w-full justify-start text-sm font-normal aria-[current=page]:font-medium aria-[current=page]:bg-panel-selected-muted aria-[current=page]:text-surface"
              :aria-current="section === item.value ? 'page' : undefined"
              @click="selectSection(item.value)"
            >
              <component :is="item.icon" class="size-3.5" aria-hidden="true" />
              {{ item.label }}
            </AppButton>
          </div>
        </nav>
      </aside>
      <main class="flex min-h-0 min-w-0 flex-1 flex-col" :aria-label="sectionTitle" :aria-busy="busy">
        <PanelHeader class="shrink-0 bg-panel" :ui="{ title: 'text-sm' }">
          <template #icon>
            <component :is="section === 'trash' ? Trash2 : PenTool" class="size-3.5" />
          </template>
          <h2>{{ sectionTitle }}</h2>
        </PanelHeader>
        <div class="flex flex-wrap items-center gap-2 border-b border-border bg-panel px-3 py-2">
          <AppInput v-model="query" class="min-w-28 flex-1" type="search" size="xs" tone="panel"
            aria-label="Search designs" placeholder="Find a design…" :ui="{ input: 'pe-7 text-sm', trailing: 'end-2' }">
            <template #trailing><icon-lucide-search class="size-3.5" aria-hidden="true" /></template>
          </AppInput>
          <AppSelect v-model="sort" label="Sort by" :options="sortOptions" size="xs" placement="below"
            :ui="{ trigger: 'w-auto min-w-32 text-sm', value: 'text-sm', content: 'design-chrome', item: 'text-sm' }" />
          <IconButton label="Refresh" side="bottom" :disabled="busy" @click="run(reload)"><icon-lucide-refresh-cw class="size-3.5" /></IconButton>
        </div>

        <div class="flex min-h-0 flex-1 flex-col overflow-auto scrollbar-thin">
          <AppAlert v-if="error && !form && !confirmation" class="m-3" :heading="error" tone="error" />
          <AppPlaceholder v-if="!loaded && !error" label="Loading designs…" role="status" :ui="{ label: 'text-sm' }" />
          <div v-else-if="visible.length" class="w-full space-y-0.5 p-2">
            <DesignFileRow v-for="design in visible" :key="design.id" :design :busy
              @open="open(design)" @rename="rename(design)" @duplicate="change(design, { action: 'duplicate' })"
              @star="change(design, { action: 'star', starred: !design.starred })"
              @trash="requestConfirmation('trash', design)" @restore="change(design, { action: 'restore' })"
              @purge="requestConfirmation('purge', design)" />
          </div>
          <AppPlaceholder v-else-if="loaded" label-as="h3" :ui="{ label: 'text-sm' }"
            :label="query.trim() ? 'No results' : section === 'trash' ? 'Trash is empty' : 'No designs yet'"
            :description="query.trim() ? 'Try a different search.' : undefined">
            <template #icon>
              <component :is="query.trim() ? Search : section === 'trash' ? Trash2 : PenTool" class="size-4" />
            </template>
          </AppPlaceholder>
        </div>
      </main>
    </div>

    <AppFormDialog :open="Boolean(form)" :heading="form?.kind === 'rename' ? 'Rename design' : 'New design'"
      description="Enter a name for the design." :ui="{ content: 'design-chrome' }" :error="error" @update:open="dismissDialog($event, 'form')" @submit="submitForm">
      <AppFormField v-slot="{ id }" label="Name">
        <AppInput :id="id" v-model="title" :readonly="busy" autofocus required :maxlength="maxTitleLength" @focus="selectTitle" />
      </AppFormField>
      <template #footer>
        <AppDialogCancel :disabled="busy">Cancel</AppDialogCancel>
        <AppButton type="submit" color="primary" variant="solid" :disabled="busy || !title.trim()">
          {{ form?.kind === 'rename' ? 'Save name' : 'Create design' }}
        </AppButton>
      </template>
    </AppFormDialog>
    <AppAlertDialogRoot :open="Boolean(confirmation)" :ui="{ content: 'design-chrome' }" @update:open="dismissDialog($event, 'confirmation')">
      <header :class="dialogUI.header">
        <AlertDialogTitle :class="dialogUI.title">{{ confirmation?.kind === 'purge' ? 'Delete design permanently?' : 'Move design to trash?' }}</AlertDialogTitle>
      </header>
      <AppDialogBody>
        <AlertDialogDescription :class="dialogUI.description">
          {{ confirmation?.kind === 'purge'
            ? `“${confirmation.design.title}” will be permanently deleted.`
            : `You can restore “${confirmation?.design.title}” from the trash.` }}
        </AlertDialogDescription>
        <AppAlert v-if="error" class="mt-2" :heading="error" tone="error" />
      </AppDialogBody>
      <AppDialogFooter>
        <AlertDialogCancel as-child><AppButton :disabled="busy">Cancel</AppButton></AlertDialogCancel>
        <AppButton color="error" variant="solid" :disabled="busy" @click="confirm">
          {{ confirmation?.kind === 'purge' ? 'Delete permanently' : 'Move to trash' }}
        </AppButton>
      </AppDialogFooter>
    </AppAlertDialogRoot>
  </div>
</template>
