import { computed } from 'vue'
import { editorPreferences, setEditorPreference } from '@/client/editor-preferences'
import type { DesignCheckPreset } from '@/shared/editor-preferences'

export { DESIGN_CHECK_PRESETS, type DesignCheckPreset } from '@/shared/editor-preferences'

export const appPreferences = computed(() => ({
  designCheck: {
    showOnCanvas: editorPreferences.showDesignIssues,
    preset: editorPreferences.designCheckPreset,
    disabledRules: editorPreferences.disabledDesignRules,
  },
}))

export function setDesignCheckPreset(preset: DesignCheckPreset) {
  setEditorPreference('designCheckPreset', preset)
}

export function setDesignIssuesOnCanvas(show: boolean | 'indeterminate') {
  setEditorPreference('showDesignIssues', show === true)
}

export function turnOffDesignCheckRule(id: string) {
  const rules = editorPreferences.disabledDesignRules
  if (!rules.includes(id)) setEditorPreference('disabledDesignRules', [...rules, id])
}

export function turnOnDesignCheckRules() {
  setEditorPreference('disabledDesignRules', [])
}
