<script setup lang="ts">
import { ref } from 'vue'
import { ArrowLeft, Check, Ellipsis, Maximize2, MessageCircle, PanelBottom, PanelRight, Redo2, Undo2, X } from 'lucide-vue-next'
import {
  DropdownMenuContent, DropdownMenuItemIndicator, DropdownMenuPortal,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger, Separator,
} from 'reka-ui'
import type { DesignParticipant } from '@/client/collaboration'
import { getAppClient } from '@/client/client-api'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import WorkspaceParticipants from './WorkspaceParticipants.vue'
import { useWorkspaceChrome, type FloatingChatContext } from './workspace-chrome'

const props = defineProps<{
  documentTitle?: string
  status?: string
  busy?: boolean
  canUndo?: boolean
  canRedo?: boolean
  participants?: readonly DesignParticipant[]
  chatDisabled?: boolean
  readChatContext?: () => FloatingChatContext | undefined
}>()
const emit = defineEmits<{
  back: []; undo: []; redo: []; close: [action: () => void]
}>()
const { hosted, placement, openingChat, chatError, chatCopy, openChat } = useWorkspaceChrome()
const menu = useMenuUI({
  content: 'design-chrome w-56 rounded-lg',
  item: 'relative cursor-default justify-start gap-1.5 rounded-md py-1 pe-8 ps-1.5 text-sm leading-5',
  icon: 'size-4 shrink-0 text-current',
})
const divider = 'h-5 w-px shrink-0 bg-border'
const moving = ref(false)
const error = ref('')
const placements = [
  { value: 'bottom', label: 'Move app to bottom', icon: PanelBottom },
  { value: 'right', label: 'Move app to right', icon: PanelRight },
  { value: 'fullscreen', label: 'Expand app', icon: Maximize2 },
] as const

function openFromHeader() {
  if (!props.readChatContext) return openChat()
  const context = props.readChatContext()
  if (context) return openChat(context)
}

async function move(value: unknown) {
  const option = placements.find((entry) => entry.value === value)
  if (!option || moving.value || placement.value === option.value) return
  moving.value = true
  error.value = ''
  try {
    const client = await getAppClient()
    await client.view.setPlacement(option.value)
    placement.value = option.value
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    moving.value = false
  }
}

async function close() {
  error.value = ''
  try {
    const client = await getAppClient()
    emit('close', () => {
      try {
        client.view.close()
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
      }
    })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
</script>

<template>
  <header class="design-chrome workspace-header grid min-h-8.5 min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b px-1
    border-[var(--design-title-bar-border,var(--color-border))] bg-[var(--design-title-bar,var(--color-panel))]"
    :class="{ 'min-[920px]:grid-cols-[fit-content(24vw)_minmax(0,1fr)_auto]': documentTitle }">
    <div v-if="documentTitle" class="flex min-h-8.5 min-w-0 items-center gap-2">
      <div class="flex min-w-0 items-center gap-1">
        <IconButton class="shrink-0" size="sm" label="Back to designs" side="bottom" :disabled="busy" @click="emit('back')">
          <ArrowLeft class="size-4" />
        </IconButton>
        <h1 class="min-w-0 truncate text-sm font-semibold text-muted" :title="documentTitle">
          {{ documentTitle }}
        </h1>
      </div>
      <template v-if="$slots['navigation-toggle']">
        <Separator decorative orientation="vertical" :class="divider" />
        <slot name="navigation-toggle" />
      </template>
    </div>
    <div v-if="documentTitle" class="col-span-full row-start-2 flex min-h-8.5 min-w-0 flex-wrap items-center gap-2
      border-t border-border min-[920px]:col-span-1 min-[920px]:col-start-2 min-[920px]:row-start-1
      min-[920px]:border-t-0">
      <Separator decorative orientation="vertical" :class="[divider, 'hidden min-[920px]:block']" />
      <slot name="menu" />
    </div>
    <div v-if="documentTitle || hosted" class="col-start-2 row-start-1 flex min-h-8.5 items-center gap-2 sm:gap-4"
      :class="{ 'min-[920px]:col-start-3': documentTitle }">
      <template v-if="documentTitle">
        <span class="whitespace-nowrap text-sm text-muted max-[480px]:sr-only" role="status">{{ status }}</span>
        <div class="flex items-center sm:-me-1.5" role="group" aria-label="Edit history">
          <IconButton size="sm" label="Undo your change" side="bottom" :disabled="busy || !canUndo" @click="emit('undo')">
            <Undo2 class="size-4" />
          </IconButton>
          <IconButton size="sm" label="Redo your change" side="bottom" :disabled="busy || !canRedo" @click="emit('redo')">
            <Redo2 class="size-4" />
          </IconButton>
        </div>
        <template v-if="participants?.length">
          <Separator decorative orientation="vertical" :class="divider" />
          <WorkspaceParticipants :participants />
        </template>
      </template>
      <template v-if="hosted">
        <Separator v-if="documentTitle" decorative orientation="vertical" :class="divider" />
        <div class="flex items-center sm:-ms-1.5" role="group" aria-label="App controls">
          <IconButton size="sm" :label="chatCopy.open" side="bottom" :disabled="busy || chatDisabled || openingChat"
            @click="openFromHeader">
            <MessageCircle class="size-4" aria-hidden="true" />
          </IconButton>
          <AppDropdownMenuRoot>
            <DropdownMenuTrigger as-child>
              <IconButton size="sm" label="App placement" side="bottom" :disabled="busy || moving">
                <Ellipsis class="size-4" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent :class="menu.content" align="end" :side-offset="4">
                <DropdownMenuRadioGroup aria-label="App placement" :model-value="placement" @update:model-value="move">
                  <DropdownMenuRadioItem v-for="option in placements" :key="option.value" :class="menu.item"
                    :value="option.value" :disabled="moving">
                    <component :is="option.icon" :class="menu.icon" aria-hidden="true" />
                    <span>{{ option.label }}</span>
                    <span class="pointer-events-none absolute end-2 flex size-4 items-center justify-center" aria-hidden="true">
                      <DropdownMenuItemIndicator><Check class="size-4" /></DropdownMenuItemIndicator>
                    </span>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </AppDropdownMenuRoot>
          <IconButton size="sm" label="Close app" side="bottom" :disabled="busy" @click="close"><X class="size-4" /></IconButton>
        </div>
      </template>
    </div>
  </header>
  <AppAlert v-if="error || chatError" class="m-2" tone="error" :heading="error || chatError" />
</template>
