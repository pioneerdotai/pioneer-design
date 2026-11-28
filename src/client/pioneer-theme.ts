import type { Theme, ThemeColors, ThemeMode } from '@pioneercompany/app-sdk/client'
import { usePreferredDark } from '@vueuse/core'
import { computed, inject, onBeforeUnmount, onMounted, provide, shallowRef, watch, type InjectionKey, type Ref } from 'vue'
import { getAppClient } from './client-api'
import { finishHostBootstrap } from './theme-bootstrap'

const palette = {
  '--color-canvas': 'background',
  '--color-surface': 'foreground',
  '--color-panel': 'sidebar',
  '--color-panel-secondary': 'background',
  '--color-panel-field': 'muted',
  '--color-panel-field-hover': 'button_secondary_hover',
  '--color-panel-focus': 'ring',
  '--color-panel-selected': 'button_primary',
  '--color-panel-selected-muted': 'sidebar_accent',
  '--color-border': 'border',
  '--color-hover': 'list_hover',
  '--color-accent': 'button_primary',
  '--color-on-accent': 'button_primary_foreground',
  '--color-primary': 'button_primary',
  '--color-on-primary': 'button_primary_foreground',
  '--color-muted': 'muted_foreground',
  '--color-input': 'background',
  '--color-ruler-bg': 'title_bar',
  '--color-ruler-tick': 'muted_foreground',
  '--color-ruler-text': 'foreground',
  '--design-title-bar': 'title_bar',
  '--design-title-bar-border': 'title_bar_border',
  '--design-popover': 'popover',
  '--design-popover-foreground': 'popover_foreground',
} as const satisfies Record<string, keyof ThemeColors>

const appearanceKey: InjectionKey<Readonly<Ref<{ mode: ThemeMode; theme?: Readonly<Theme> }>>> = Symbol('Pioneer appearance')

export function providePioneerTheme() {
  const preferredDark = usePreferredDark()
  const initialMode = shallowRef<ThemeMode>()
  const theme = shallowRef<Readonly<Theme>>()
  const appearance = computed(() => ({
    mode: theme.value?.mode ?? initialMode.value ?? (preferredDark.value ? 'dark' : 'light'),
    theme: theme.value,
  } as const))
  provide(appearanceKey, appearance)

  let active = true
  let unsubscribe: (() => void) | undefined
  let fallback: ReturnType<typeof setTimeout> | undefined
  onMounted(() => {
    const root = document.documentElement
    const reveal = () => {
      clearTimeout(fallback)
      delete root.dataset.designThemePending
    }
    const nativeMode = getComputedStyle(root).getPropertyValue('--pioneer-color-scheme').trim()
    if (nativeMode === 'dark' || nativeMode === 'light') initialMode.value = nativeMode
    if ('designThemePending' in root.dataset) fallback = setTimeout(reveal, 3000)
    watch(appearance, ({ mode, theme }) => {
      root.dataset.theme = mode
      if (theme) {
        for (const [token, role] of Object.entries(palette)) {
          root.style.setProperty(token, theme.colors[role])
        }
        root.style.setProperty('--design-scrollbar', `${theme.colors.scrollbar_thumb} ${theme.colors.scrollbar}`)
        reveal()
      }
    }, { immediate: true, flush: 'sync' })
    void getAppClient().then(app => {
      if (!active) return
      unsubscribe = app.theme.subscribe(snapshot => { theme.value = snapshot })
      finishHostBootstrap('pioneer.theme', !app.theme.current)
    }).catch(() => {
      finishHostBootstrap('pioneer.theme', false)
      if (active) reveal()
    })
  })
  onBeforeUnmount(() => {
    active = false
    clearTimeout(fallback)
    unsubscribe?.()
  })
}

export function usePioneerTheme() {
  return inject(appearanceKey)!
}
