import { AVAILABLE_LOCALES, localeSetting } from '@open-pencil/vue/i18n'
import { onBeforeUnmount, onMounted } from 'vue'
import { getAppClient } from './client-api'
import { finishHostBootstrap } from './theme-bootstrap'

export function usePioneerLocale() {
  localeSetting.set('en')
  let active = true
  let unsubscribe: (() => void) | undefined
  onMounted(() => {
    void getAppClient().then(app => {
      if (!active) return
      unsubscribe = app.locale.lang.subscribe(lang => {
        const requested = lang.toLowerCase() === 'zh' ? 'zh-cn' : lang.toLowerCase()
        const locale = AVAILABLE_LOCALES.find(code => code.toLowerCase() === requested) ?? 'en'
        localeSetting.set(locale)
        document.documentElement.lang = locale
      })
      finishHostBootstrap('pioneer.locale', app.locale.lang.current === null)
    }).catch(() => finishHostBootstrap('pioneer.locale', false))
  })
  onBeforeUnmount(() => {
    active = false
    unsubscribe?.()
  })
}
