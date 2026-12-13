import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'

import { maxOf } from '@open-pencil/std/arrays'

import type { EditorStore } from '@/components/editor/context/document-editor'
import {
  readLibraryPriority,
} from '@/components/libraries/model/preferences'
import type { LibraryService } from './model'
import { scopeLibraryUpdateGroups } from '@/components/libraries/model/updates/groups'
import type { LibraryAssetUpdateGroup } from '@/components/libraries/model/updates/groups'
import { reportLibraryError } from '@/components/libraries/feedback'

export function useLibraryManager(
  open: Ref<boolean>,
  editor: EditorStore,
  service: LibraryService
) {
  const section = ref<'browse' | 'updates'>('browse')
  const loading = ref(false)
  const showAllPages = ref(false)
  const applying = ref<string | null>(null)
  const updateGroups = ref<LibraryAssetUpdateGroup[]>([])
  /**
   * Whether this opening's first read has finished. The dialog shows once it has, so it never
   * opens on the previous opening's updates, or on none, and then fills in.
   */
  const ready = ref(false)
  let requestId = 0
  watch(
    open,
    (isOpen) => {
      if (!isOpen) return
      ready.value = false
      // A read still running from before this opening must not mark it ready.
      requestId++
    },
    { flush: 'sync' }
  )
  const visibleUpdateGroups = computed(() =>
    scopeLibraryUpdateGroups(editor, updateGroups.value, showAllPages.value)
  )
  /**
   * Updates of libraries no asset row shown here offers, such as one changing only the styles and
   * variables it brought in, which are the whole document's, or one whose instances are on other
   * pages.
   */
  const libraryUpdates = computed(() =>
    service.updates.value.flatMap((update) => {
      if (visibleUpdateGroups.value.some((group) => group.libraryId === update.libraryId)) return []
      const summary = service.summaries.value.find((item) => item.libraryId === update.libraryId)
      return [
        {
          libraryId: update.libraryId,
          name: summary?.name ?? update.libraryId,
          changeCount: update.changes.length
        }
      ]
    })
  )


  async function refresh() {
    const request = ++requestId
    loading.value = true
    let read = false
    try {
      await service.refresh(editor)
      const groups = await service.getUpdateGroups(editor)
      if (request === requestId) updateGroups.value = groups
      read = true
    } catch (cause) {
      if (request === requestId) {
        reportLibraryError(cause)
      }
    } finally {
      if (request === requestId) {
        loading.value = false
        // A first read that failed has nothing current to show, so the dialog does not open.
        if (read || ready.value) ready.value = true
        else open.value = false
      }
    }
  }

  async function runOperation(operation: () => Promise<void>): Promise<void> {
    try {
      await operation()
    } catch (cause) {
      reportLibraryError(cause)
    }
  }

  async function browseCommunity() {
    loading.value = true
    try {
      await runOperation(async () => { await service.browseCommunity(editor) })
    } finally {
      loading.value = false
    }
  }

  async function toggleLibrary(libraryId: string) {
    loading.value = true
    try {
      await runOperation(async () => {
        if (editor.graph.enabledLibraries.get(libraryId)?.enabled)
          await service.disable(editor, libraryId)
        else await service.enable(editor, libraryId)
        await refresh()
      })
    } finally {
      loading.value = false
    }
  }

  function preferLibrary(libraryId: string) {
    const priority = maxOf([
      0,
      ...service.summaries.value.map((item) => readLibraryPriority(item.libraryId))
    ])
    service.setPriority(libraryId, priority + 1)
  }

  async function updateAsset(group: LibraryAssetUpdateGroup) {
    applying.value = `${group.libraryId}:${group.assetKey}`
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(editor, [group], `Update ${group.name}`)
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  async function updateLibrary(update: { libraryId: string; name: string }) {
    applying.value = `library:${update.libraryId}`
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(editor, [], `Update ${update.name}`, [update.libraryId])
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  async function updateAll() {
    applying.value = 'all'
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(
          editor,
          visibleUpdateGroups.value,
          'Update all library assets',
          libraryUpdates.value.map((update) => update.libraryId)
        )
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  watch(
    () => [open.value, editor.state.currentPageId] as const,
    ([isOpen]) => {
      if (isOpen) void refresh()
    },
    { immediate: true }
  )

  // A collaborator's change to the document's libraries shows while the manager is open.
  onScopeDispose(
    editor.onEditorEvent('document:libraries-changed', () => {
      if (open.value) void refresh()
    })
  )


  return {
    section,
    loading,
    ready,
    showAllPages,
    applying,
    visibleUpdateGroups,
    libraryUpdates,
    refresh,
    browseCommunity,
    toggleLibrary,
    preferLibrary,
    updateAsset,
    updateLibrary,
    updateAll
  }
}
