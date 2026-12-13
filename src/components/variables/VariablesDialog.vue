<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { DialogTitle } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref, shallowRef } from 'vue'

import type { DesignTokenBundle } from '@open-pencil/core/io/formats/design-tokens'
import type { TokenStylesheetFormat } from '@open-pencil/dom-css/export'
import { variablesStylesheet } from './model/stylesheet'
import { errorMessage } from '@open-pencil/std/errors'
import { useDocumentShortcuts } from '@open-pencil/vue/editor/keyboard'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/components/editor/context/document-editor'
import {
  DESIGN_TOKEN_FILE_ACCEPT,
  exportDesignTokenArchive,
  readDesignTokenImport
} from '@/components/variables/model/design-tokens'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogClose, AppDialogRoot } from '@/components/ui/dialog'
import TokensPanel from '@/components/variables/TokensPanel.vue'

import { pendingVariableFocus } from './model/dialog'
const store = useEditorStore()
const focus = pendingVariableFocus(store)
onBeforeUnmount(() => { focus.value = null })
const open = defineModel<boolean>('open', { required: true })
const notice = ref('')
/** Undo and redo reach the document from inside the dialog, as they do on the canvas. */
const onKeydown = useDocumentShortcuts()

const variables = useMessages('variables/panel')
const common = useMessages('common')
/** Expanding gives a large design system most of the window; it is kept for this session. */
const expanded = ref(false)
async function copyTokens(format: TokenStylesheetFormat) {
  try {
    const result = variablesStylesheet(store.graph, { format })
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': result.then(({ css }) => new Blob([css], { type: 'text/plain' })),
    })])
    const { issues } = await result
    notice.value = issues.map((issue) => issue.message).join(' ')
  } catch (error) { reportFailure(error) }
}

const TokenImportDialog = defineAsyncComponent(
  () => import('@/components/variables/TokenImportDialog.vue')
)
const importBundle = shallowRef<DesignTokenBundle | null>(null)
const importOpen = ref(false)

function reportFailure(error: unknown) {
  notice.value = errorMessage(error)
}

/** The latest import asked for; an earlier one still reading does not replace its preview. */
let importRequest = 0

/** Token files, a folder's worth, or a zip of them; the import dialog shows what they would do. */
function importFiles(files: readonly File[]) {
  const request = ++importRequest
  void (async () => {
    const bundle = await readDesignTokenImport(files)
    if (request !== importRequest) return
    importBundle.value = bundle
    importOpen.value = true
  })().catch((error: unknown) => {
    if (request === importRequest) reportFailure(error)
  })
}

const tokenFiles = useFileDialog({ accept: DESIGN_TOKEN_FILE_ACCEPT, multiple: true, reset: true })
tokenFiles.onChange((files) => {
  if (files?.length) importFiles([...files])
})

function exportTokens() {
  void exportDesignTokenArchive(store).then((issues) => {
    notice.value = issues.join(' ')
  }).catch(reportFailure)
}
</script>

<template>
  <AppDialogRoot
    v-model:open="open"
    :size="expanded ? 'screen' : 'xl'"
    :height="expanded ? 'screen' : 'full'"
    data-test-id="variables-dialog"
    @keydown="onKeydown"
    :aria-describedby="undefined"
  >
    <DialogTitle class="sr-only">{{ variables.localVariables }}</DialogTitle>
    <p v-if="notice" role="status" class="px-3 py-2 text-surface">{{ notice }}</p>
    <TokensPanel :focus @copy="copyTokens" @export="exportTokens">
      <template #actions>
        <IconButton
          :label="variables.importDesignTokens"
          data-test-id="variables-import-tokens"
          @click="tokenFiles.open()"
        >
          <icon-lucide-file-input class="size-3.5" />
        </IconButton>
        <IconButton
          :label="expanded ? variables.collapse : variables.expand"
          data-test-id="variables-expand"
          @click="expanded = !expanded"
        >
          <icon-lucide-minimize-2 v-if="expanded" class="size-3.5" />
          <icon-lucide-maximize-2 v-else class="size-3.5" />
        </IconButton>
        <AppDialogClose :ariaLabel="common.close" />
      </template>
    </TokensPanel>
    <TokenImportDialog v-if="importBundle" v-model:open="importOpen" :bundle="importBundle" />
  </AppDialogRoot>
</template>
