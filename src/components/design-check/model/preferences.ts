import { ref } from 'vue'

export const DESIGN_CHECK_PRESETS = ['recommended', 'strict', 'accessibility'] as const
export type DesignCheckPreset = (typeof DESIGN_CHECK_PRESETS)[number]

export const appPreferences = ref({
  designCheck: {
    showOnCanvas: false,
    preset: 'recommended' as DesignCheckPreset,
    disabledRules: [] as string[],
  },
})

export function setDesignCheckPreset(preset: DesignCheckPreset) {
  appPreferences.value.designCheck.preset = preset
}

export function setDesignIssuesOnCanvas(show: boolean | 'indeterminate') {
  appPreferences.value.designCheck.showOnCanvas = show === true
}

export function turnOffDesignCheckRule(id: string) {
  const rules = appPreferences.value.designCheck.disabledRules
  if (!rules.includes(id)) rules.push(id)
}

export function turnOnDesignCheckRules() {
  appPreferences.value.designCheck.disabledRules = []
}
