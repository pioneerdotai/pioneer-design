import { editorPreferences, setEditorPreference } from '@/client/editor-preferences'
import { computed } from 'vue'

import { COMPONENT_STYLINGS, type ComponentStyling } from '@open-pencil/dom-css/export'

/** Whether a stored or chosen value is a styling the Code tab offers. */
export function isStyling(value: string): value is ComponentStyling {
  return COMPONENT_STYLINGS.some((styling) => styling === value)
}

/**
 * How the Code tab styles generated HTML and components, remembered across sessions: Tailwind
 * utilities by default, which read shorter than a stylesheet beside the markup.
 */
export const codeStyling = computed<ComponentStyling>({
  get: () => editorPreferences.codeStyling,
  set: (value) => setEditorPreference('codeStyling', value)
})
