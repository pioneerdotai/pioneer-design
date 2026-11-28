<script setup lang="ts">
import { ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from 'reka-ui'
import { ChevronRight } from 'lucide-vue-next'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'

defineProps<{ entries: MenuEntry[] }>()
</script>

<template>
  <template v-for="(entry, index) in entries" :key="index">
    <ContextMenuSeparator v-if="entry.separator" class="menu-divider" />
    <ContextMenuSub v-else-if="entry.sub">
      <ContextMenuSubTrigger class="menu-row" :disabled="entry.disabled">{{ entry.label }} <ChevronRight :size="13" /></ContextMenuSubTrigger>
      <ContextMenuPortal><ContextMenuSubContent class="menu"><CanvasMenuItems :entries="entry.sub" /></ContextMenuSubContent></ContextMenuPortal>
    </ContextMenuSub>
    <ContextMenuItem v-else class="menu-row" :disabled="entry.disabled"
      @select="entry.onCheckedChange ? entry.onCheckedChange(!entry.checked) : entry.action?.()">
      {{ entry.checked ? '✓ ' : '' }}{{ entry.label }}<kbd>{{ entry.shortcut }}</kbd>
    </ContextMenuItem>
  </template>
</template>
