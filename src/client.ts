import './client/browser-storage'
import { createSSRApp } from 'vue'
import { StartClient, configureHydrationSuppressions, hydrateStart } from '@tanstack/vue-start/client'
void hydrateStart().then((router) => {
  const app = createSSRApp(StartClient, { router })
  configureHydrationSuppressions(app, router)
  app.mount('#__app')
})
