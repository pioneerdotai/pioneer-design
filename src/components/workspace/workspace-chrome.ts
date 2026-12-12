import { computed, inject, onMounted, provide, ref, type InjectionKey } from 'vue'
import { useLocale } from '@open-pencil/vue/i18n'
import type { AppPlacement, OpenFloatingThreadOptions } from '@pioneercompany/app-sdk/client'
import { getAppClient } from '@/client/client-api'

export type FloatingChatContext = NonNullable<OpenFloatingThreadOptions['context']>
const chromeKey: InjectionKey<ReturnType<typeof provideWorkspaceChrome>> = Symbol('workspace chrome')
export function provideWorkspaceChrome() {
  const hosted = ref(false)
  const placement = ref<AppPlacement>('fullscreen')
  const openingChat = ref(false)
  const chatError = ref('')
  const { locale } = useLocale()
  const chatCopy = computed(() => locale.value === 'ru'
    ? { open: 'Открыть плавающий чат', write: 'Написать агенту', failed: 'Не удалось открыть плавающий чат.',
        tooLarge: 'Выделение слишком большое. Выберите меньше слоёв.' }
    : { open: 'Open floating chat', write: 'Write to agent', failed: 'Could not open the floating chat.',
        tooLarge: 'The selection is too large. Select fewer layers.' })
  onMounted(() => {
    const nativeBase = (window as Window & { __pioneerAppBaseUrl?: unknown }).__pioneerAppBaseUrl
    hosted.value = window.parent !== window || typeof nativeBase === 'string'
  })

  async function openChat(context?: FloatingChatContext) {
    if (!hosted.value || openingChat.value) return
    chatError.value = ''
    if (context && new TextEncoder().encode(JSON.stringify(context.data)).byteLength > 8192) {
      chatError.value = chatCopy.value.tooLarge
      return
    }
    openingChat.value = true
    try {
      const client = await getAppClient()
      await client.view.openFloatingThread(context ? { context } : undefined)
    } catch {
      chatError.value = chatCopy.value.failed
    } finally {
      openingChat.value = false
    }
  }

  const chrome = { hosted, placement, openingChat, chatError, chatCopy, openChat }
  provide(chromeKey, chrome)
  return chrome
}

export function useWorkspaceChrome() {
  return inject(chromeKey)!
}
