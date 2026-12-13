import { createRetainedScopePlugin } from '@open-pencil/vue/lifecycle/retention'
import { createSSRApp } from 'vue'
import { StartClient, configureHydrationSuppressions, hydrateStart } from '@tanstack/vue-start/client'
void hydrateStart().then((router) => {
  const app = createSSRApp(StartClient, { router })
  app.use(createRetainedScopePlugin())
  configureHydrationSuppressions(app, router)
  app.mount('#__app')
})
