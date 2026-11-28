import { inject, onMounted, provide, ref, type InjectionKey } from 'vue'
import type { AppPlacement } from '@pioneercompany/app-sdk/client'

const chromeKey: InjectionKey<ReturnType<typeof provideWorkspaceChrome>> = Symbol('workspace chrome')
export function provideWorkspaceChrome() {
  const hosted = ref(false)
  const placement = ref<AppPlacement>('fullscreen')
  onMounted(() => {
    const nativeBase = (window as Window & { __pioneerAppBaseUrl?: unknown }).__pioneerAppBaseUrl
    hosted.value = window.parent !== window || typeof nativeBase === 'string'
  })

  const chrome = { hosted, placement }
  provide(chromeKey, chrome)
  return chrome
}

export function useWorkspaceChrome() {
  return inject(chromeKey)!
}
