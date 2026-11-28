import { fontManager } from '@open-pencil/core/text'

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
  return listFamilies()
}
