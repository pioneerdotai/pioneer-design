import { createServerEntry, createStartHandler, defaultStreamHandler, getRequestHeader } from '@tanstack/vue-start/server'
import { viewBase } from './shared/paths'

export default createServerEntry({
  fetch: createStartHandler({
    handler: defaultStreamHandler,
    transformAssets: {
      cache: false,
      transform: ({ url }) => ({
        href: viewBase(getRequestHeader('pioneer-app-base-path')) + url.replace(/^(?:\.\/|\/)+/, ''),
      }),
    },
  }),
})
