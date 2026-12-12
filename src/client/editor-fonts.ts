import { createEventHook } from '@vueuse/core'
import { watchEffect } from 'vue'
import { browserWebFontFetch } from '@/components/editor/fonts/browser-fetch'
import { editorPreferences } from './editor-preferences'
import { fontManager } from '@open-pencil/core/text'

const installedFonts = createEventHook<void>()
export const onInstalledFontsChanged = installedFonts.on

if (typeof window !== 'undefined') {
  fontManager.setFallbackUserAgent(navigator.userAgent)
  fontManager.setWebFontFetch(browserWebFontFetch)
  watchEffect(() => {
    fontManager.setOnlineFontProviders(editorPreferences.onlineFonts ? { ...editorPreferences.fontProviders } : {})
  })
}

export function listFamilies() {
  return fontManager.listFamilyOptions()
}

export function loadFont(family: string, style = 'Regular', characters = '', signal?: AbortSignal) {
  return fontManager.loadFont(family, style, characters, signal)
}

export function localFontAccessState() {
  return fontManager.localAccessState()
}

export async function requestLocalFontAccess() {
  await fontManager.requestLocalFontAccess()
  if (localFontAccessState() === 'granted') void installedFonts.trigger()
  return listFamilies()
}
