import { editorPreferences, setEditorPreference } from '@/client/editor-preferences'

export function readLibraryPriority(id: string) {
  return Object.hasOwn(editorPreferences.libraryPriorities, id) ? editorPreferences.libraryPriorities[id] : 0
}

export function writeLibraryPriority(id: string, priority: number) {
  setEditorPreference('libraryPriorities', { ...editorPreferences.libraryPriorities, [id]: priority })
}
