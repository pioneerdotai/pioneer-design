<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'
import { useDesignMenus } from '@/components/editor/clipboard'
import { ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import {
  DropdownMenuContent, DropdownMenuPortal, DropdownMenuItem, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from 'reka-ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import CommandPalette from './CommandPalette.vue'
import MenuItems from './MenuItems.vue'

const { download } = defineProps<{ disabled?: boolean; download?: () => Promise<void> }>()
const emit = defineEmits<{ save: []; back: []; failed: [message: string] }>()
const menus = useMessages('menu')
const { appMenu } = useDesignMenus()
const downloading = ref(false)

async function downloadFig() {
  if (!download || downloading.value) return
  downloading.value = true
  try {
    await download()
  } catch (error) {
    emit('failed', error instanceof Error ? error.message : String(error))
  } finally {
    downloading.value = false
  }
}
</script>
<template>
  <nav class="flex min-w-0 flex-wrap items-center" aria-label="Editor menu">
    <AppDropdownMenuRoot>
      <DropdownMenuTrigger as-child>
        <AppButton size="sm" class="px-1.5 text-[0.8rem] leading-normal font-medium aria-expanded:bg-hover aria-expanded:text-surface" :disabled>{{ menus.file }}</AppButton>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="menu design-chrome max-h-[85vh] overflow-y-auto text-sm" align="start" :side-offset="4">
          <DropdownMenuItem class="menu-row" @select="emit('save')">Save <kbd>⌘S</kbd></DropdownMenuItem>
          <DropdownMenuSub v-if="download">
            <DropdownMenuSubTrigger class="menu-row" :disabled="downloading">Download as <ChevronRight :size="13" /></DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent class="menu design-chrome text-sm">
                <DropdownMenuItem class="menu-row" @select="downloadFig">FIG</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuItem class="menu-row" @select="emit('back')">Back to designs</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </AppDropdownMenuRoot>
    <AppDropdownMenuRoot v-for="menu in appMenu" :key="menu.label">
      <DropdownMenuTrigger as-child>
        <AppButton size="sm" class="px-1.5 text-[0.8rem] leading-normal font-medium aria-expanded:bg-hover aria-expanded:text-surface" :disabled>{{ menu.label }}</AppButton>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="menu design-chrome max-h-[85vh] overflow-y-auto text-sm" align="start" :side-offset="4"><MenuItems :entries="menu.items" /></DropdownMenuContent>
      </DropdownMenuPortal>
    </AppDropdownMenuRoot>
  </nav>
  <CommandPalette :menus="appMenu" @failed="emit('failed', $event)" />
</template>
