import { locale } from '@open-pencil/vue/i18n'

const formats = new Map<string, Intl.NumberFormat>()

export function formatNumber(value: number): string {
  const language = locale.get()
  let format = formats.get(language)
  if (!format) {
    format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    formats.set(language, format)
  }
  return format.format(value)
}
