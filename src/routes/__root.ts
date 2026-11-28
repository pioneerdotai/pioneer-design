import { createIsomorphicFn } from '@tanstack/vue-start'
import { getRequestHeader } from '@tanstack/vue-start/server'
import { Body, createRootRoute, HeadContent, Html, Outlet, Scripts } from '@tanstack/vue-router'
import { h } from 'vue'
import { providePioneerTheme } from '../client/pioneer-theme'
import { usePioneerLocale } from '../client/pioneer-locale'
import { themeBootstrapScript, themeBootstrapStyle } from '../client/theme-bootstrap'
import { viewBase } from '../shared/paths'
import '../styles/style.css'

const getBase = createIsomorphicFn().server(() => viewBase(getRequestHeader('pioneer-app-base-path')))
  .client(() => document.querySelector('base')?.getAttribute('href') ?? '/')

export const Route = createRootRoute({
  loader: () => ({ base: getBase() }),
  head: () => ({ meta: [{ title: 'Pioneer Design' }, { charSet: 'utf-8' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }] }),
  component: {
    setup() {
      usePioneerLocale()
      providePioneerTheme()
      const data = Route.useLoaderData()
      return () => h(Html, import.meta.env.SSR ? { lang: 'en' } : null, { default: () => [
        h('head', [
          h('base', { href: data.value.base }),
          h('style', themeBootstrapStyle),
          h('script', { innerHTML: themeBootstrapScript }),
          h(HeadContent),
        ]),
        h(Body, null, { default: () => [h(Outlet), h(Scripts)] }),
      ] })
    },
  },
})
