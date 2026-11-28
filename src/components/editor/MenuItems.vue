<script setup lang="ts">
import { DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from 'reka-ui'
import { ChevronRight } from 'lucide-vue-next'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'
defineProps<{ entries: MenuEntry[] }>()
</script>
<template>
  <template v-for="(entry, index) in entries" :key="index">
    <DropdownMenuSeparator v-if="entry.separator" class="menu-divider" />
    <DropdownMenuSub v-else-if="entry.sub">
      <DropdownMenuSubTrigger class="menu-row" :disabled="entry.disabled">{{ entry.label }} <ChevronRight :size="13" /></DropdownMenuSubTrigger>
      <DropdownMenuPortal><DropdownMenuSubContent class="menu design-chrome text-sm"><MenuItems :entries="entry.sub" /></DropdownMenuSubContent></DropdownMenuPortal>
    </DropdownMenuSub>
    <DropdownMenuItem v-else class="menu-row" :disabled="entry.disabled"
      @select="entry.onCheckedChange ? entry.onCheckedChange(!entry.checked) : entry.action?.()">
      {{ entry.checked ? '✓ ' : '' }}{{ entry.label }}<kbd>{{ entry.shortcut }}</kbd>
    </DropdownMenuItem>
  </template>
</template>
