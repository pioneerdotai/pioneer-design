<script setup lang="ts">
import { MessageCircle } from 'lucide-vue-next'
import { ContextMenuItem, ContextMenuSeparator } from 'reka-ui'
import { useWorkspaceChrome, type FloatingChatContext } from '../workspace/workspace-chrome'

defineProps<{ context?: FloatingChatContext }>()
const { hosted, openingChat, chatCopy, openChat } = useWorkspaceChrome()
</script>

<template>
  <template v-if="hosted && context">
    <ContextMenuSeparator class="menu-divider" />
    <ContextMenuItem class="menu-row !justify-start" :disabled="openingChat" @select="openChat(context)">
      <MessageCircle :size="16" aria-hidden="true" />
      {{ chatCopy.write }}
    </ContextMenuItem>
  </template>
</template>
