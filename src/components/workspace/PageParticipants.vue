<script setup lang="ts">
import { computed, ref } from 'vue'
import { HoverCardContent, HoverCardPortal, HoverCardRoot, HoverCardTrigger } from 'reka-ui'
import { useMessages } from '@open-pencil/vue/i18n'
import { useInlineSide } from '@/components/ui/direction/inline-side'
import { usePresence } from '@/components/editor/context/presence'
import ParticipantAvatar from './ParticipantAvatar.vue'

const { pageId } = defineProps<{ pageId: string }>()
const { byPage, following, toggle } = usePresence()
const people = computed(() => byPage.value.get(pageId) ?? [])
const messages = useMessages('collaboration')
const side = useInlineSide('end')
const open = ref(false)
</script>

<template>
  <HoverCardRoot v-if="people.length" v-model:open="open" :open-delay="350" :close-delay="150">
    <HoverCardTrigger as-child>
      <slot :people />
    </HoverCardTrigger>
    <HoverCardPortal>
      <HoverCardContent data-test-id="page-presence-card" class="menu design-chrome text-xs"
        :side align="start" :side-offset="8">
        <div class="px-2 py-1 text-2xs font-semibold text-muted">{{ messages.onThisPage }}</div>
        <div v-for="person in people" :key="person.id" class="flex items-center gap-2 px-2 py-1">
          <ParticipantAvatar :person class="size-5 text-2xs" />
          <span class="min-w-0 flex-1 truncate">{{ person.name }}</span>
          <button v-if="person.view" type="button" class="shrink-0 cursor-pointer rounded p-1 text-primary hover:bg-hover"
            :aria-label="following?.id === person.id ? messages.stopFollowing({ name: person.name }) : messages.follow({ name: person.name })"
            @click="toggle(person); open = false">
            <icon-lucide-circle-stop v-if="following?.id === person.id" class="size-4" />
            <icon-lucide-scan-eye v-else class="size-4" />
          </button>
        </div>
      </HoverCardContent>
    </HoverCardPortal>
  </HoverCardRoot>
  <slot v-else :people />
</template>
