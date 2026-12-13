import { computed, inject, onScopeDispose, provide, ref, watch, watchEffect, type InjectionKey, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import type { DesignParticipant } from '@/client/collaboration'
import type { PresenceView } from '@/shared/collaboration'
import type { EditorStore } from './document-editor'

const key: InjectionKey<ReturnType<typeof providePresence>> = Symbol('design-presence')

export function providePresence(
  store: EditorStore, participants: Ref<DesignParticipant[]>, publish: (view: PresenceView) => void,
) {
  const { state } = store
  const pane = computed(() => store.getActivePane())

  // The world point at the centre is independent of each person's panel and window sizes.
  watchEffect(() => {
    const { viewportWidth, viewportHeight } = pane.value
    if (!viewportWidth || !viewportHeight) return
    const { currentPageId, panX, panY, zoom } = state
    publish({ pageId: currentPageId, x: (viewportWidth / 2 - panX) / zoom, y: (viewportHeight / 2 - panY) / zoom, zoom })
  })

  const byPage = computed(() => {
    const pages = new Map<string, DesignParticipant[]>()
    for (const person of participants.value) {
      const page = person.view?.pageId ?? person.pointer?.pageId
      if (person.self || !page) continue
      const people = pages.get(page) ?? []
      people.push(person)
      pages.set(page, people)
    }
    return pages
  })

  const targetId = ref<string>()
  const following = computed(() => participants.value.find(person => person.id === targetId.value && !person.self))
  const view = computed(() => following.value?.view)
  const stop = () => { targetId.value = undefined }
  function toggle(person: DesignParticipant) {
    if (person.self || !person.view) return
    targetId.value = targetId.value === person.id ? undefined : person.id
  }

  let applying = false
  let switching = false
  async function follow() {
    const target = view.value
    if (!target || !store.graph.getPages().some(page => page.id === target.pageId)) return stop()
    if (switching) return
    if (target.pageId !== state.currentPageId) {
      switching = true
      try {
        await store.switchPage(target.pageId)
      } catch {
        stop()
      } finally {
        switching = false
      }
      if (!view.value) return
      if (view.value.pageId !== target.pageId) return void follow()
      if (state.currentPageId !== target.pageId) return stop()
    }
    const { x, y, zoom } = view.value
    applying = true
    try { store.centerOn(x, y, zoom) } finally { applying = false }
  }

  // Presence snapshots also change on cursor moves. Only follow viewport changes.
  watch([targetId, () => view.value?.pageId, () => view.value?.x, () => view.value?.y, () => view.value?.zoom,
    () => pane.value.viewportWidth, () => pane.value.viewportHeight], follow, { flush: 'post' })
  onScopeDispose(store.onEditorEvent('viewport:changed', () => { if (!applying && !switching) stop() }))
  onScopeDispose(store.onEditorEvent('page:changed', id => { if (id !== view.value?.pageId && !switching) stop() }))
  watch(store.activePaneId, stop)
  useEventListener(window, 'keydown', event => {
    if (event.key === 'Escape' && following.value) {
      event.stopImmediatePropagation()
      event.preventDefault()
      stop()
    }
  }, { capture: true })
  onScopeDispose(stop)

  const presence = { byPage, following, stop, toggle }
  provide(key, presence)
  return presence
}

export function usePresence() {
  const presence = inject(key)
  if (!presence) throw new Error('Design presence context is missing.')
  return presence
}
