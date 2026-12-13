<script setup lang="ts">
import { Bot } from 'lucide-vue-next'
import { AvatarFallback, AvatarImage, AvatarRoot } from 'reka-ui'
import type { DesignParticipant } from '@/client/collaboration'

defineProps<{ person: DesignParticipant }>()
</script>

<template>
  <AvatarRoot class="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-hover font-semibold text-surface">
    <AvatarImage v-if="person.avatarUrl" :src="person.avatarUrl" crossorigin="anonymous" referrer-policy="no-referrer"
      alt="" aria-hidden="true" class="size-full object-cover" />
    <AvatarFallback class="flex size-full items-center justify-center" aria-hidden="true">
      <Bot v-if="person.kind === 'agent'" class="size-3" />
      <span v-else>{{ Array.from(person.name)[0]?.toUpperCase() }}</span>
    </AvatarFallback>
  </AvatarRoot>
</template>
