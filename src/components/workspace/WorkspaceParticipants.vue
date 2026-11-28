<script setup lang="ts">
import { computed } from 'vue'
import { Bot } from 'lucide-vue-next'
import { AvatarFallback, AvatarImage, AvatarRoot } from 'reka-ui'
import type { DesignParticipant } from '@/client/collaboration'
import Tip from '@/components/ui/overlay/Tip.vue'

const { participants } = defineProps<{ participants: readonly DesignParticipant[] }>()
const visibleCount = 3
const people = computed(() => {
  const identities = new Map<string, DesignParticipant>()
  for (const person of participants) {
    const key = person.kind === 'agent' ? 'agent:' + person.agentId : 'human:' + person.userId
    if (!identities.has(key) || person.self) identities.set(key, person)
  }
  return [...identities.values()].sort((first, second) => Number(second.self) - Number(first.self))
})
const overflow = computed(() => people.value.slice(visibleCount))

function label(person: DesignParticipant) {
  if (person.self) return person.name + ' · You'
  return person.kind === 'agent' && person.name !== 'Pioneer agent' ? person.name + ' · Agent' : person.name
}
</script>

<template>
  <div v-if="people.length" class="isolate flex shrink-0 -space-x-1.5" role="group" aria-label="Participants">
    <Tip v-for="person in people.slice(0, visibleCount)" :key="person.id" as-child :label="label(person)" side="bottom">
      <AvatarRoot class="relative flex size-6 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--design-title-bar,var(--color-panel))] bg-hover
        text-2xs font-semibold text-surface focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary"
        :aria-label="label(person)" role="img" tabindex="0">
        <AvatarImage v-if="person.avatarUrl" :src="person.avatarUrl" crossorigin="anonymous" referrer-policy="no-referrer"
          alt="" aria-hidden="true" class="size-full object-cover" />
        <AvatarFallback class="flex size-full items-center justify-center" aria-hidden="true">
          <Bot v-if="person.kind === 'agent'" class="size-3" />
          <span v-else>{{ Array.from(person.name)[0]?.toUpperCase() }}</span>
        </AvatarFallback>
      </AvatarRoot>
    </Tip>
    <Tip v-if="overflow.length" as-child :label="overflow.map(label).join(', ')" side="bottom">
      <span class="relative flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-[var(--design-title-bar,var(--color-panel))] bg-hover px-0.5
        text-2xs font-semibold text-surface focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary"
        :aria-label="overflow.map(label).join(', ')" role="img" tabindex="0">+{{ overflow.length }}</span>
    </Tip>
  </div>
</template>
