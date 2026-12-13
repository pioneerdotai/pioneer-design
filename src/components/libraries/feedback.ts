import { ref } from 'vue'
import { errorMessage } from '@open-pencil/std/errors'

export const libraryError = ref('')
export function reportLibraryError(cause: unknown) {
  libraryError.value = errorMessage(cause)
}

export function openExternalLink(href: string) {
  const url = URL.parse(href)
  if (url && ['https:', 'http:'].includes(url.protocol)) window.open(url.href, '_blank', 'noopener,noreferrer')
}
