import { createRouter } from '@tanstack/vue-router'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const base = typeof document === 'undefined' ? '/' : new URL(document.baseURI).pathname
  return createRouter({
    routeTree,
    scrollRestoration: false,
    rewrite: base === '/' ? undefined : {
      input({ url }) {
        if (url.pathname.startsWith(base)) url.pathname = '/' + url.pathname.slice(base.length)
        return url
      },
      output({ url }) {
        url.pathname = base + url.pathname.replace(/^\//, '')
        return url
      },
    },
  })
}
