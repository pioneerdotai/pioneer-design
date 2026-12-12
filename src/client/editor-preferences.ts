import { uniq } from 'es-toolkit'
import { editorDefaults } from '../shared/editor-preferences'
import { computed } from 'vue'
import { usePioneerStorage } from './pioneer-storage'

const preferences = usePioneerStorage('icon-preferences', {
  ...editorDefaults,
  recentIcons: [] as string[],
  lastIconSet: '',
  layerLayout: null as string | null,
})

export const loadEditorPreferences = preferences.load
export const recentIcons = computed(() => preferences.values.recentIcons)
export const lastIconSet = computed(() => preferences.values.lastIconSet)

export function setLastIconSet(prefix: string) {
  preferences.set('lastIconSet', prefix)
}

export function rememberIcon(name: string) {
  preferences.set('recentIcons', uniq([name, ...recentIcons.value]).slice(0, 24))
}

// Reka reads the layout synchronously when it registers the panels.
export const layerLayoutStorage = {
  getItem: () => preferences.values.layerLayout,
  setItem: (_key: string, value: string) => preferences.set('layerLayout', value),
}

export const editorPreferences = preferences.values
export const setEditorPreference = preferences.set
export const setMinimapShown = (show: boolean) => preferences.set('showMinimap', show)
export const workspaceLayoutStorage = {
  getItem: () => preferences.values.workspaceLayout,
  setItem: (_key: string, value: string) => preferences.set('workspaceLayout', value),
}
