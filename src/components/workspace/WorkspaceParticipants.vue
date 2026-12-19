<script setup lang="ts">
import { computed } from 'vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from 'reka-ui'
import { useMessages } from '@open-pencil/vue/i18n'
import type { DesignParticipant } from '@/client/collaboration'
import { usePresence } from '@/components/editor/context/presence'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import ParticipantAvatar from './ParticipantAvatar.vue'

const { participants } = defineProps<{ participants: readonly DesignParticipant[] }>()
const { following, toggle } = usePresence()
const messages = useMessages('collaboration')
const visibleCount = 3
// Two windows of the same account can be working on different pages.
const people = computed(() => [...participants].sort((a, b) => Number(b.self) - Number(a.self)))
const overflow = computed(() => people.value.slice(visibleCount))

function label(person: DesignParticipant) {
  if (person.self) return person.name + ' · You'
  if (person.view) return following.value?.id === person.id
    ? messages.value.stopFollowing({ name: person.name }) : messages.value.follow({ name: person.name })
  return person.kind === 'agent' && person.name !== 'Pioneer agent' ? person.name + ' · Agent' : person.name
}

const badge = 'relative flex items-center justify-center rounded-full border-2 border-[var(--design-title-bar,var(--color-panel))] bg-hover text-2xs font-semibold text-surface focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary'
const avatarBadge = badge + ' size-6 shrink-0'
</script>

<template>
  <div v-if="people.length" class="isolate flex shrink-0 -space-x-1.5" role="group" aria-label="Participants">
    <Tip v-for="person in people.slice(0, visibleCount)" :key="person.id" as-child :label="label(person)" side="bottom">
      <button v-if="!person.self && person.view" type="button" :class="avatarBadge"
        class="cursor-pointer hover:z-10 hover:ring-1 hover:ring-primary aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-primary"
        :aria-label="label(person)" :aria-pressed="following?.id === person.id" @click="toggle(person)">
        <ParticipantAvatar :person class="size-5" />
      </button>
      <ParticipantAvatar v-else :person :class="avatarBadge" :aria-label="label(person)" role="img" tabindex="0" />
    </Tip>
    <AppDropdownMenuRoot v-if="overflow.length">
      <DropdownMenuTrigger :class="badge" class="h-6 min-w-6 cursor-pointer px-0.5" :aria-label="messages.morePeople({ count: String(overflow.length) })">
        +{{ overflow.length }}
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="menu design-chrome max-h-[70vh] overflow-y-auto text-sm" align="end" :side-offset="4">
          <DropdownMenuItem v-for="person in overflow" :key="person.id" class="menu-row" :disabled="!person.view" @select="toggle(person)">
            <ParticipantAvatar :person class="size-5 text-2xs" />
            {{ label(person) }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </AppDropdownMenuRoot>
  </div>
</template>
